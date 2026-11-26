package com.shoestore.inventory;

import com.shoestore.inventory.sale.application.ports.in.ProcessSaleUseCase;
import com.shoestore.inventory.sale.application.ports.in.CancelSaleUseCase;
import com.shoestore.inventory.sale.application.ports.out.SaleRepositoryPort;
import com.shoestore.inventory.sale.domain.model.*;
import com.shoestore.inventory.shared.time.BusinessTime;
import com.shoestore.inventory.product.infrastructure.adapters.out.persistence.entity.ProductJpaEntity;
import com.shoestore.inventory.product.infrastructure.adapters.out.persistence.entity.ProductVariantJpaEntity;
import com.shoestore.inventory.product.infrastructure.adapters.out.persistence.entity.ColorJpaEntity;
import com.shoestore.inventory.sale.application.ports.in.GetSalesHistoryUseCase;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class SaleHistoryPersistenceTests {
    @Test
    @EnabledIfEnvironmentVariable(named = "HIST_TEST_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/postgres")
    void midnightBelongsToOneDayAndNewDatesUseLima() throws Exception {
        String url = System.getenv("HIST_TEST_JDBC_URL");
        try (var connection = DriverManager.getConnection(url, "tx01_fixture", "fixture-only");
             var statement = connection.createStatement()) {
            try (var result = statement.executeQuery("select count(*) from information_schema.tables where table_schema = 'public'")) {
                assertTrue(result.next());
                assertEquals(0, result.getInt(1), "Use an empty disposable PostgreSQL cluster.");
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
            var today = BusinessTime.now().toLocalDate();
            var start = today.atStartOfDay();
            jdbc.update("insert into users (id, username, role) values (101, 'history-fixture', 'CASHIER'), (102, 'other-fixture', 'CASHIER')");
            jdbc.update("insert into products (id, name, status) values (1, 'Prueba de fecha', true)");
            jdbc.update("insert into colors (id, name) values (1, 'Negro')");
            jdbc.update("insert into product_variants (id, product_id, color_id, size, catalog_price, stock) values (77, 1, 1, 40, 10, 5)");
            var dates = List.of(start.minusNanos(1000), start, start.plusDays(1).minusNanos(1000), start.plusDays(1));
            for (int i = 0; i < dates.size(); i++) {
                jdbc.update("insert into sales (id, user_id, total, payment_type, status, created_at) values (?, 101, 10, 'CASH', 'COMPLETED', ?)",
                        100 + i, dates.get(i));
            }
            jdbc.update("insert into sales (id, user_id, total, payment_type, status, created_at) values (104, 102, 10, 'CASH', 'COMPLETED', ?)",
                    start.plusHours(1));
            var repository = app.getBean(SaleRepositoryPort.class);
            var tx = new TransactionTemplate(app.getBean(PlatformTransactionManager.class));
            tx.executeWithoutResult(status -> {
                assertEquals(List.of(101L, 102L, 104L), ids(repository.findByDateRange(start, start.plusDays(1))));
                assertEquals(List.of(101L, 102L), ids(repository.findByOwnerAndDateRange(101L, start, start.plusDays(1))));
                assertEquals(List.of(103L), ids(repository.findByDateRange(start.plusDays(1), start.plusDays(2))));
                assertEquals(List.of(100L), ids(repository.findByDateRange(start.minusDays(1), start)));
            });
            var history = app.getBean(GetSalesHistoryUseCase.class);
            assertEquals(List.of(101L, 102L, 104L), ids(history.getTodaySales(null)));
            assertEquals(List.of(101L, 102L), ids(history.getTodaySales(101L)));
            assertEquals(List.of(103L), ids(history.getSalesByPeriod(today.plusDays(1), today.plusDays(1))));
            var before = BusinessTime.now().minusSeconds(1);
            var sales = app.getBean(ProcessSaleUseCase.class);
            var key = UUID.randomUUID();
            Sale saved = sales.processSale(sale(), key, "a".repeat(64));
            assertFalse(saved.getCreatedAt().isBefore(before));
            assertFalse(saved.getCreatedAt().isAfter(BusinessTime.now().plusSeconds(1)));
            Sale retried = sales.processSale(sale(), key, "a".repeat(64));
            assertEquals(saved.getId(), retried.getId());
            assertEquals(saved.getCreatedAt(), retried.getCreatedAt());
            Sale cancelled = app.getBean(CancelSaleUseCase.class).cancelSale(saved.getId());
            assertEquals(saved.getCreatedAt(), cancelled.getCreatedAt());
            assertEquals(5, jdbc.queryForObject("select stock from product_variants where id = 77", Integer.class));
            assertEquals(dates.get(1), jdbc.queryForObject("select created_at from sales where id = 101", java.time.LocalDateTime.class));
            tx.executeWithoutResult(status -> {
                var entityManager = app.getBean(EntityManager.class);
                var variant = new ProductVariantJpaEntity();
                variant.setProduct(entityManager.getReference(ProductJpaEntity.class, 1L));
                variant.setColor(entityManager.getReference(ColorJpaEntity.class, 1L));
                variant.setSize(41);
                variant.setStock(2);
                variant.setCatalogPrice(BigDecimal.TEN);
                entityManager.persist(variant);
                entityManager.flush();
                assertFalse(variant.getCreatedAt().isBefore(before));
                assertFalse(variant.getCreatedAt().isAfter(BusinessTime.now().plusSeconds(1)));
            });
        }
    }

    private List<Long> ids(List<Sale> sales) {
        return sales.stream().map(Sale::getId).sorted().toList();
    }

    private Sale sale() {
        var sale = new Sale();
        sale.setUserId(101L);
        sale.setPaymentType(PaymentType.CASH);
        sale.setItems(List.of(new SaleItem(null, 77L, BigDecimal.TEN, 1, null)));
        return sale;
    }
}
