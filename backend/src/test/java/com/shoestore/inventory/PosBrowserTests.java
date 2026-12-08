package com.shoestore.inventory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "POS_TEST_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/postgres")
class PosBrowserTests {
    @Test
    void browserSaleAndCatalogChangesPersistAfterRetriesAndRejectedWrites() throws Exception {
        Path frontend = Path.of("../frontend").toAbsolutePath().normalize();
        assertTrue(Files.isRegularFile(frontend.resolve("dist/index.html")), "Ejecuta npm run build en frontend antes de esta prueba.");
        String url = System.getenv("POS_TEST_JDBC_URL");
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
                "--spring.config.location=classpath:/application.properties", "--spring.profiles.active=test",
                "--spring.datasource.url=" + url, "--spring.datasource.username=tx01_fixture",
                "--spring.datasource.password=fixture-only", "--spring.jpa.hibernate.ddl-auto=validate",
                "--spring.sql.init.mode=never", "--spring.jpa.show-sql=false",
                "--server.address=127.0.0.1", "--server.port=0")) {
            var jdbc = app.getBean(JdbcTemplate.class);
            String suffix = UUID.randomUUID().toString();
            String password = UUID.randomUUID().toString();
            String encoded = app.getBean(PasswordEncoder.class).encode(password);
            String[] usernames = { "qa-admin-" + suffix, "qa-cashier-" + suffix, "qa-other-" + suffix };
            for (int i = 0; i < usernames.length; i++) {
                jdbc.update("insert into users (id, username, full_name, password_hash, role, active) values (?, ?, ?, ?, ?, true)",
                        100 + i, usernames[i], "Empleado de prueba " + i, encoded, i == 0 ? "ADMIN" : "CASHIER");
            }
            jdbc.update("insert into products (id, name, status) values (1, 'Calzado de prueba integrada', true)");
            jdbc.update("insert into colors (id, name) values (1, 'Negro'), (2, 'Marrón')");
            jdbc.update("""
                    insert into product_variants (id, product_id, color_id, size, catalog_price, stock)
                    values (77, 1, 1, 40, 10, 5), (78, 1, 2, 40, 12, 4), (79, 1, 1, 41, 11, 3)
                    """);
            jdbc.execute("alter table products alter column id restart with 2");
            jdbc.execute("alter table colors alter column id restart with 3");
            jdbc.execute("alter table product_variants alter column id restart with 80");
            Path artifacts = Path.of("target/pos-browser").toAbsolutePath();
            Files.createDirectories(artifacts);
            var command = new ProcessBuilder("node", "tests/live-pos-browser.mjs",
                    "http://127.0.0.1:" + app.getEnvironment().getProperty("local.server.port"))
                    .directory(frontend.toFile()).redirectErrorStream(true)
                    .redirectOutput(artifacts.resolve("browser.log").toFile());
            command.environment().put("POS_ADMIN_USERNAME", usernames[0]);
            command.environment().put("POS_CASHIER_USERNAME", usernames[1]);
            command.environment().put("POS_OTHER_USERNAME", usernames[2]);
            command.environment().put("POS_TEST_PASSWORD", password);
            command.environment().put("POS_TEST_ARTIFACT_DIR", artifacts.toString());
            var browser = command.start();
            try {
                assertTrue(browser.waitFor(100, TimeUnit.SECONDS), "El recorrido de navegador excedió 100 segundos.");
                assertEquals(0, browser.exitValue(), () -> {
                    try { return Files.readString(artifacts.resolve("browser.log")); }
                    catch (Exception exception) { return "No se pudo leer el log del recorrido."; }
                });
            } finally {
                if (browser.isAlive()) browser.destroyForcibly().waitFor(5, TimeUnit.SECONDS);
            }
            // JDBC reads outside the application transaction verify committed state.
            assertEquals(2, jdbc.queryForObject("select count(*) from sales", Integer.class));
            assertEquals(2, jdbc.queryForObject("select count(*) from sale_idempotency", Integer.class));
            Long cashId = jdbc.queryForObject("select id from sales where payment_type = 'CASH'", Long.class);
            assertEquals("CANCELLED", jdbc.queryForObject("select status from sales where id = ?", String.class, cashId));
            assertEquals(101L, jdbc.queryForObject("select user_id from sales where id = ?", Long.class, cashId));
            assertEquals(0, new BigDecimal("30.75").compareTo(jdbc.queryForObject("select total from sales where id = ?", BigDecimal.class, cashId)));
            assertEquals(List.of(77L, 78L), jdbc.queryForList("select variant_id from sale_items where sale_id = ? order by variant_id", Long.class, cashId));
            assertEquals(List.of(2, 1), jdbc.queryForList("select quantity from sale_items where sale_id = ? order by variant_id", Integer.class, cashId));
            assertEquals(List.of(new BigDecimal("19.00"), new BigDecimal("11.75")),
                    jdbc.queryForList("select subtotal from sale_items where sale_id = ? order by variant_id", BigDecimal.class, cashId));
            Long yapeId = jdbc.queryForObject("select id from sales where payment_type = 'YAPE_PLIN'", Long.class);
            assertEquals("COMPLETED", jdbc.queryForObject("select status from sales where id = ?", String.class, yapeId));
            assertEquals(100L, jdbc.queryForObject("select user_id from sales where id = ?", Long.class, yapeId));
            assertEquals(new BigDecimal("10.00"), jdbc.queryForObject("select total from sales where id = ?", BigDecimal.class, yapeId));
            assertEquals(List.of(77L), jdbc.queryForList("select variant_id from sale_items where sale_id = ?", Long.class, yapeId));
            assertEquals(List.of(1), jdbc.queryForList("select quantity from sale_items where sale_id = ?", Integer.class, yapeId));
            assertEquals(List.of(5, 4, 2), jdbc.queryForList("select stock from product_variants where product_id = 1 order by id", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from customers", Integer.class));
            assertEquals(2, jdbc.queryForObject("select count(*) from products", Integer.class));
            assertEquals(6, jdbc.queryForObject("select count(*) from product_variants", Integer.class));
            Long productId = jdbc.queryForObject("select id from products where name = 'Modelo QA catálogo editado'", Long.class);
            assertNotEquals(1L, productId);
            assertEquals("Edición integrada", jdbc.queryForObject("select description from products where id = ?", String.class, productId));
            assertEquals(List.of(80L, 81L, 82L), jdbc.queryForList("select id from product_variants where product_id = ? order by id", Long.class, productId));
            assertEquals(List.of(38, 38, 39), jdbc.queryForList("select size from product_variants where product_id = ? order by id", Integer.class, productId));
            assertEquals(List.of(2, 4, 1), jdbc.queryForList("select stock from product_variants where product_id = ? order by id", Integer.class, productId));
            assertEquals(List.of(new BigDecimal("55.50"), new BigDecimal("60.25"), new BigDecimal("65.75")),
                    jdbc.queryForList("select catalog_price from product_variants where product_id = ? order by id", BigDecimal.class, productId));
            assertEquals(List.of("Marrón Caramelo", "Negro", "Negro"), jdbc.queryForList("""
                    select c.name from product_variants v join colors c on c.id = v.color_id
                    where v.product_id = ? order by v.id
                    """, String.class, productId));
        }
    }
}
