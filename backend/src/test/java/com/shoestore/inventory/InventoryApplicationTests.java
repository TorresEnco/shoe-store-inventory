package com.shoestore.inventory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import com.shoestore.inventory.shared.config.DataInitializer;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;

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
		}
	}

}
