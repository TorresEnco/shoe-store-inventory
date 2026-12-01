package com.shoestore.inventory;

import com.shoestore.inventory.analytics.application.ports.in.GetParetoAnalysisUseCase;
import com.shoestore.inventory.product.application.ports.in.GetProductsUseCase;
import com.shoestore.inventory.sale.application.ports.in.GetSalesHistoryUseCase;
import com.shoestore.inventory.shared.time.BusinessTime;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "PERF_TEST_JDBC_URL", matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/postgres")
class ReadPerformanceTests {
    @Test
    void measuresReadsWithFreshSessionsAndChecksResults() throws Exception {
        String url = System.getenv("PERF_TEST_JDBC_URL");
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
                "--spring.sql.init.mode=never", "--spring.jpa.open-in-view=false", "--spring.jpa.show-sql=false",
                "--spring.jpa.properties.hibernate.generate_statistics=true",
                "--spring.jpa.properties.hibernate.session.events.log=false",
                "--logging.level.org.hibernate.stat=OFF", "--server.address=127.0.0.1", "--server.port=0")) {
            var statistics = app.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
            var products = app.getBean(GetProductsUseCase.class);
            var history = app.getBean(GetSalesHistoryUseCase.class);
            var analytics = app.getBean(GetParetoAnalysisUseCase.class);
            var jdbc = app.getBean(JdbcTemplate.class);
            String fixture = Files.readString(Path.of("src/test/resources/read-performance-fixture.sql"));
            for (int size : new int[] { 100, 1000 }) {
                jdbc.execute(fixture.replace("PRODUCT_COUNT", Integer.toString(size)));
                System.out.printf("PERF fixture products=%d variants=%d sales=%d items=%d%n", size, size * 8, size * 20, size * 40);
                var catalog = measure("catalog", products::getAllProducts, statistics, 1);
                assertEquals(size, catalog.size());
                assertEquals(size, catalog.stream().map(product -> product.getId()).distinct().count());
                assertEquals(size / 10, catalog.stream().filter(product -> !product.getStatus()).count());
                for (var product : catalog) {
                    assertNotNull(product.getBrand().getName());
                    assertNotNull(product.getCategory().getDescription());
                    assertEquals(8, product.getVariants().size());
                    assertEquals(List.of(37, 37, 38, 38, 39, 39, 40, 40),
                            product.getVariants().stream().map(variant -> variant.getSize()).toList());
                    assertEquals(2, product.getVariants().stream().map(variant -> variant.getColor().getName()).distinct().count());
                }
                var today = BusinessTime.now().toLocalDate();
                var sales = measure("history-period", () -> history.getSalesByPeriod(today.minusDays(30), today), statistics, 1);
                assertEquals(size * 20, sales.size());
                assertEquals(size * 20, sales.stream().map(sale -> sale.getId()).distinct().count());
                assertTrue(sales.stream().allMatch(sale -> sale.getItems().size() == 2 && sale.getCustomerId() != null));
                assertEquals(0, BigDecimal.valueOf(size * 400L).compareTo(sales.stream()
                        .map(sale -> sale.getTotal()).reduce(BigDecimal.ZERO, BigDecimal::add)));
                var ownerSales = measure("history-owner", () -> history.getTodaySales(101L), statistics, 1);
                assertEquals(jdbc.queryForObject("select count(*) from sales where user_id = 101 and created_at >= ? and created_at < ?",
                        Long.class, today.atStartOfDay(), today.plusDays(1).atStartOfDay()).longValue(), ownerSales.size());
                assertTrue(ownerSales.stream().allMatch(sale -> sale.getUserId().equals(101L)));
                var report = measure("analytics-30", () -> analytics.getParetoReport(30), statistics, 3);
                assertEquals(size * 36, report.getTotalSold());
                assertEquals(0, BigDecimal.valueOf(size * 360L).compareTo(report.getTotalRevenue()));
                assertTrue(report.getAtRiskPairs() >= 80);
            }
            jdbc.update("insert into products (id, name, status, created_at) values (1001, 'Sin variantes', true, ?)", BusinessTime.now());
            var withEmpty = measure("catalog-empty-relations", products::getAllProducts, statistics, 1);
            assertEquals(1001, withEmpty.size());
            var emptyProduct = withEmpty.stream().filter(product -> product.getId().equals(1001L)).findFirst().orElseThrow();
            assertNull(emptyProduct.getBrand());
            assertNull(emptyProduct.getCategory());
            assertTrue(emptyProduct.getVariants().isEmpty());
            assertTrue(measure("history-no-owner-sales", () -> history.getTodaySales(999L), statistics, 1).isEmpty());
            jdbc.update("update sales set customer_id = null where id = 1");
            var today = BusinessTime.now().toLocalDate();
            assertNull(history.getSalesByPeriod(today.minusDays(30), today).stream()
                    .filter(sale -> sale.getId().equals(1L)).findFirst().orElseThrow().getCustomerId());
        }
    }

    private <T> T measure(String label, Supplier<T> read, Statistics statistics, long queryBudget) {
        read.get(); // Warm query plans; each proxied use case opens a fresh persistence context.
        long[] elapsed = new long[3];
        long statements = -1;
        T result = null;
        for (int i = 0; i < elapsed.length; i++) {
            statistics.clear();
            long start = System.nanoTime();
            result = read.get();
            elapsed[i] = System.nanoTime() - start;
            long count = statistics.getPrepareStatementCount();
            assertEquals(1, statistics.getSessionOpenCount(), "Each read must use a fresh persistence context.");
            assertTrue(count <= queryBudget, label + " exceeds its query budget: " + count);
            if (statements >= 0) assertEquals(statements, count, "Query count must be stable across fresh sessions.");
            statements = count;
        }
        Arrays.sort(elapsed);
        System.out.printf(Locale.ROOT, "PERF %s statements=%d median_ms=%.2f max_ms=%.2f%n",
                label, statements, elapsed[1] / 1_000_000.0, elapsed[2] / 1_000_000.0);
        return result;
    }
}
