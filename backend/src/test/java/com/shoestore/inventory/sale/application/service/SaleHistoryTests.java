package com.shoestore.inventory.sale.application.service;

import com.shoestore.inventory.customer.application.ports.out.CustomerRepositoryPort;
import com.shoestore.inventory.product.application.ports.out.ProductRepositoryPort;
import com.shoestore.inventory.sale.application.ports.out.SaleRepositoryPort;
import org.junit.jupiter.api.Test;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import static org.mockito.Mockito.*;

class SaleHistoryTests {
    private final SaleRepositoryPort sales = mock(SaleRepositoryPort.class);

    private SaleService service(String instant) {
        return new SaleService(sales, mock(ProductRepositoryPort.class), mock(CustomerRepositoryPort.class),
                Clock.fixed(Instant.parse(instant), ZoneId.of("Asia/Tokyo")));
    }

    @Test void adminDayUsesLimaBeforeMidnightEvenWhenClockUsesTokyo() {
        service("2026-11-27T04:59:59Z").getTodaySales(null);
        verify(sales).findByDateRange(LocalDate.of(2026, 11, 26).atStartOfDay(),
                LocalDate.of(2026, 11, 27).atStartOfDay());
        verifyNoMoreInteractions(sales);
    }

    @Test void cashierDayChangesExactlyAtMidnightInLima() {
        service("2026-11-27T05:00:00Z").getTodaySales(7L);
        verify(sales).findByOwnerAndDateRange(7L, LocalDate.of(2026, 11, 27).atStartOfDay(),
                LocalDate.of(2026, 11, 28).atStartOfDay());
        verifyNoMoreInteractions(sales);
    }

    @Test void inclusiveDatePeriodEndsAtTheFollowingMidnight() {
        service("2026-11-27T04:59:59Z").getSalesByPeriod(LocalDate.of(2026, 11, 26), LocalDate.of(2026, 11, 27));
        verify(sales).findByDateRange(LocalDate.of(2026, 11, 26).atStartOfDay(),
                LocalDate.of(2026, 11, 28).atStartOfDay());
    }

    @Test void aSingleDateUsesExactlyOneDay() {
        var day = LocalDate.of(2026, 11, 26);
        service("2026-11-27T04:59:59Z").getSalesByPeriod(day, day);
        verify(sales).findByDateRange(day.atStartOfDay(), day.plusDays(1).atStartOfDay());
    }
}
