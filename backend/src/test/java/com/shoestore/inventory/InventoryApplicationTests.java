package com.shoestore.inventory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import com.shoestore.inventory.shared.config.DataInitializer;
import com.shoestore.inventory.user.application.ports.in.UserManagementUseCase;
import com.shoestore.inventory.user.domain.exception.InvalidPasswordException;
import com.shoestore.inventory.user.domain.exception.UserDeactivationException;
import com.shoestore.inventory.user.domain.model.Role;
import com.shoestore.inventory.user.domain.model.User;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "CTX_TEST_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/postgres")
class InventoryApplicationTests {

	@Test
	void contextLoadsWithoutLocalConfigurationOrDemoData() throws Exception {
		String url = System.getenv("CTX_TEST_JDBC_URL");
		try (var connection = DriverManager.getConnection(url, "tx01_fixture", "fixture-only");
			 var statement = connection.createStatement()) {
			try (var tables = statement.executeQuery("select count(*) from information_schema.tables where table_schema = 'public'")) {
				assertTrue(tables.next());
				assertEquals(0, tables.getInt(1), "Use un clúster PostgreSQL desechable vacío.");
			}
			for (String migration : List.of("000-initial-schema.sql", "001-sale-idempotency.sql", "002-sale-and-stock-integrity.sql")) {
				statement.execute(Files.readString(Path.of("db/migrations/" + migration)));
			}
		}
		try (var app = SpringApplication.run(InventoryApplication.class,
				"--spring.config.location=classpath:/application.properties",
				"--spring.profiles.active=test,demo", "--spring.datasource.url=" + url,
				"--spring.datasource.username=tx01_fixture", "--spring.datasource.password=fixture-only",
				"--spring.jpa.hibernate.ddl-auto=validate", "--spring.sql.init.mode=never",
				"--spring.jpa.show-sql=false", "--server.address=127.0.0.1", "--server.port=0")) {
			assertEquals(url, app.getEnvironment().getProperty("spring.datasource.url"));
			assertTrue(app.getBeansOfType(DataInitializer.class).isEmpty());
			var jdbc = app.getBean(JdbcTemplate.class);
			for (String table : List.of("users", "products", "product_variants", "customers", "sales", "sale_items")) {
				assertEquals(0L, jdbc.queryForObject("select count(*) from " + table, Long.class), table);
			}
			verifyAccountSafeguards(app.getBean(UserManagementUseCase.class), jdbc,
					new TransactionTemplate(app.getBean(PlatformTransactionManager.class)));
		}
	}

	private void verifyAccountSafeguards(UserManagementUseCase users, JdbcTemplate jdbc, TransactionTemplate tx)
			throws Exception {
		assertThrows(InvalidPasswordException.class,
				() -> users.createFirstAdmin("operator-one", "Operador uno", "weak"));
		assertEquals(0L, jdbc.queryForObject("select count(*) from users", Long.class));

		users.createFirstAdmin("operator-one", "Operador uno", "Fixture pass 01");
		var firstId = jdbc.queryForObject("select id from users where username = 'operator-one'", Long.class);
		var second = new User();
		second.setFullName("Operador dos");
		second.setUsername("operator-two");
		second.setRole(Role.ADMIN);
		second.setPassword("Fixture pass 02");
		var secondId = users.createUser(second).getId();

		var competing = new CompletableFuture<UserDeactivationException.Reason>();
		Thread worker = Thread.ofVirtual().unstarted(() -> {
			try {
				var rejected = assertThrows(UserDeactivationException.class,
						() -> users.toggleUserStatus(firstId, secondId));
				competing.complete(rejected.getReason());
			} catch (Throwable failure) {
				competing.completeExceptionally(failure);
			}
		});
		try {
			tx.executeWithoutResult(status -> {
				assertFalse(users.toggleUserStatus(secondId, firstId).getActive());
				worker.start();
				long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
				while (!competing.isDone() && System.nanoTime() < deadline) {
					if (Boolean.TRUE.equals(jdbc.queryForObject("""
							select exists (select 1 from pg_locks
							 where relation = 'users'::regclass and not granted
							   and mode = 'ShareRowExclusiveLock')
							""", Boolean.class))) {
						return;
					}
					LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(20));
				}
				fail("The concurrent account change must wait for the first transaction.");
			});
			assertEquals(UserDeactivationException.Reason.LAST_ACTIVE_ADMIN, competing.get(6, TimeUnit.SECONDS));
			assertEquals(List.of(firstId), jdbc.queryForList(
					"select id from users where role = 'ADMIN' and active", Long.class));
		} finally {
			worker.join(6_000);
		}
	}
}
