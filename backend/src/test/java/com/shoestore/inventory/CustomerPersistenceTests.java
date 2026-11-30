package com.shoestore.inventory;

import com.shoestore.inventory.customer.application.ports.out.CustomerRepositoryPort;
import com.shoestore.inventory.product.domain.exception.InsufficientStockException;
import com.shoestore.inventory.sale.application.ports.in.CancelSaleUseCase;
import com.shoestore.inventory.sale.application.ports.in.ProcessSaleUseCase;
import com.shoestore.inventory.sale.domain.exception.SaleAlreadyCancelledException;
import com.shoestore.inventory.sale.domain.model.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

class CustomerPersistenceTests {
    @Test
    @EnabledIfEnvironmentVariable(named = "DATA_TEST_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/postgres")
    void customerIdentityAndNetPairsSurviveConcurrencyRetriesCancellationAndRollback() throws Exception {
        String url = System.getenv("DATA_TEST_JDBC_URL");
        try (var connection = DriverManager.getConnection(url, "tx01_fixture", "fixture-only");
             var statement = connection.createStatement()) {
            try (var tables = statement.executeQuery("select count(*) from information_schema.tables where table_schema = 'public'")) {
                assertTrue(tables.next());
                assertEquals(0, tables.getInt(1), "Use an empty disposable PostgreSQL cluster.");
            }
            for (String migration : List.of("000-initial-schema.sql", "001-sale-idempotency.sql", "002-sale-and-stock-integrity.sql")) {
                statement.execute(Files.readString(Path.of("db/migrations/" + migration)));
            }
        }
        try (var app = SpringApplication.run(InventoryApplication.class,
                "--spring.profiles.active=prod", "--spring.datasource.url=" + url,
                "--spring.datasource.username=tx01_fixture", "--spring.datasource.password=fixture-only",
                "--spring.jpa.show-sql=false", "--server.address=127.0.0.1", "--server.port=0")) {
            var jdbc = app.getBean(JdbcTemplate.class);
            jdbc.update("insert into users (id, username, role) values (101, 'data-fixture', 'CASHIER')");
            jdbc.update("insert into products (id, name, status) values (1, 'Prueba de cliente', true)");
            jdbc.update("insert into colors (id, name) values (1, 'Negro')");
            jdbc.update("insert into product_variants (id, product_id, color_id, size, catalog_price, stock) values (77, 1, 1, 40, 10, 20), (78, 1, 1, 41, 10, 20)");
            jdbc.update("insert into customers (id, name, phone, total_purchases) values (100, 'Homónimo', '5550101', 999), (101, 'Homónimo', '5550102', 999), (102, 'Sin ventas', null, 999)");
            var customers = app.getBean(CustomerRepositoryPort.class);
            var sales = app.getBean(ProcessSaleUseCase.class);
            var cancellations = app.getBean(CancelSaleUseCase.class);
            assertEquals(0, customers.findById(100L).orElseThrow().getTotalPurchases());
            assertEquals(0, customers.findById(102L).orElseThrow().getTotalPurchases());
            assertEquals(2, customers.findByNameOrPhone("homónimo").size());
            assertEquals(1, customers.findByNameOrPhone("5550102").size());

            Sale first;
            var barrier = new CyclicBarrier(2);
            try (var pool = Executors.newFixedThreadPool(2)) {
                var a = pool.submit(() -> { barrier.await(10, TimeUnit.SECONDS); return sales.processSale(sale(100L, 77L, 2)); });
                var b = pool.submit(() -> { barrier.await(10, TimeUnit.SECONDS); return sales.processSale(sale(100L, 78L, 3)); });
                first = a.get(20, TimeUnit.SECONDS);
                b.get(20, TimeUnit.SECONDS);
            }
            assertEquals(5, customers.findById(100L).orElseThrow().getTotalPurchases());
            assertEquals(0, customers.findById(101L).orElseThrow().getTotalPurchases());
            assertEquals("Homónimo", first.getCustomerName());
            assertEquals("5550101", jdbc.queryForObject("select phone from customers where id = 100", String.class));
            cancellations.cancelSale(first.getId());
            assertThrows(SaleAlreadyCancelledException.class, () -> cancellations.cancelSale(first.getId()));
            assertEquals(3, customers.findById(100L).orElseThrow().getTotalPurchases());

            var key = UUID.randomUUID();
            Sale saved = sales.processSale(sale(101L, 77L, 1), key, "a".repeat(64));
            Sale retried = sales.processSale(sale(101L, 77L, 1), key, "a".repeat(64));
            assertEquals(saved.getId(), retried.getId());
            assertEquals(1, customers.findById(101L).orElseThrow().getTotalPurchases());
            assertEquals(List.of(3, 1, 0), customers.findAllWithMetrics().stream().map(customer -> customer.getTotalPurchases()).toList());

            Sale newA = sale(null, 77L, 1);
            newA.setCustomerName("Homónimo");
            newA.setCustomerPhone("5550101");
            Sale newB = sale(null, 78L, 1);
            newB.setCustomerName("Homónimo");
            newB.setCustomerPhone("5550103");
            newA = sales.processSale(newA);
            newB = sales.processSale(newB);
            assertNotEquals(newA.getCustomerId(), newB.getCustomerId());
            assertNotEquals(100L, newA.getCustomerId());
            assertNotEquals(101L, newB.getCustomerId());
            assertEquals(4, customers.findByNameOrPhone("Homónimo").size());
            assertEquals(2, customers.findByNameOrPhone("5550101").size());
            assertEquals(1, customers.findById(newA.getCustomerId()).orElseThrow().getTotalPurchases());
            assertEquals(999, jdbc.queryForObject("select total_purchases from customers where id = 100", Integer.class));

            long count = jdbc.queryForObject("select count(*) from customers", Long.class);
            Sale invalid = sale(null, 77L, 999);
            invalid.setCustomerName("Cliente que debe revertirse");
            assertThrows(InsufficientStockException.class, () -> sales.processSale(invalid));
            assertEquals(count, jdbc.queryForObject("select count(*) from customers", Long.class));
            assertEquals(3, customers.findById(100L).orElseThrow().getTotalPurchases());
        }
    }

    private Sale sale(Long customerId, long variantId, int quantity) {
        var sale = new Sale();
        sale.setUserId(101L);
        sale.setCustomerId(customerId);
        sale.setPaymentType(PaymentType.CASH);
        sale.setItems(List.of(new SaleItem(null, variantId, BigDecimal.TEN, quantity, null)));
        return sale;
    }
}
