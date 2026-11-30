package com.shoestore.inventory.sale.application.service;

import com.shoestore.inventory.customer.application.ports.out.CustomerRepositoryPort;
import com.shoestore.inventory.customer.domain.model.Customer;
import com.shoestore.inventory.product.application.ports.out.ProductRepositoryPort;
import com.shoestore.inventory.product.domain.model.Product;
import com.shoestore.inventory.product.domain.model.ProductVariant;
import com.shoestore.inventory.sale.application.ports.out.SaleRepositoryPort;
import com.shoestore.inventory.sale.domain.exception.InvalidSaleException;
import com.shoestore.inventory.sale.domain.model.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SaleCustomerTests {
    private final CustomerRepositoryPort customers = mock(CustomerRepositoryPort.class);
    private final ProductRepositoryPort products = mock(ProductRepositoryPort.class);
    private final SaleRepositoryPort sales = mock(SaleRepositoryPort.class);
    private final SaleService service = new SaleService(sales, products, customers);

    @BeforeEach void catalog() {
        var variant = new ProductVariant();
        variant.setProductId(1L);
        when(products.findVariantById(77L)).thenReturn(Optional.of(variant));
        when(products.findById(1L)).thenReturn(Optional.of(new Product()));
        when(sales.save(any())).thenAnswer(call -> call.getArgument(0));
    }

    @Test void selectedCustomerUsesServerIdentityWithoutChangingMetadataOrCounters() {
        var customer = new Customer(12L, "Cliente elegido", "5550101", 4, null);
        when(customers.findById(12L)).thenReturn(Optional.of(customer));
        var sale = sale();
        sale.setCustomerId(12L);
        sale.setCustomerName("Nombre ajeno");
        sale.setCustomerPhone("Otro teléfono");
        service.processSale(sale);
        assertEquals("Cliente elegido", sale.getCustomerName());
        assertEquals("5550101", sale.getCustomerPhone());
        assertEquals(4, customer.getTotalPurchases());
        verify(customers, never()).save(any());
        verify(customers, never()).findByNameOrPhone(anyString());
    }

    @Test void typedCustomerIsNewEvenWhenNameAndPhoneAlreadyExist() {
        when(customers.save(any())).thenAnswer(call -> {
            Customer customer = call.getArgument(0);
            customer.setId(21L);
            return customer;
        });
        var sale = sale();
        sale.setCustomerName("  Homónimo  ");
        sale.setCustomerPhone(" 5550102 ");
        service.processSale(sale);
        assertEquals(21L, sale.getCustomerId());
        assertEquals("Homónimo", sale.getCustomerName());
        verify(customers, never()).findByNameOrPhone(anyString());
        verify(customers).save(argThat(customer -> customer.getId().equals(21L)
                && "5550102".equals(customer.getPhone()) && customer.getTotalPurchases() == null));
    }

    @Test void publicCustomerDoesNotCreateOrAssociateARecord() {
        var sale = sale();
        service.processSale(sale);
        assertEquals("Público General", sale.getCustomerName());
        assertNull(sale.getCustomerId());
        verifyNoInteractions(customers);
    }

    @Test void missingOrInvalidCustomerRejectsBeforeStockAndSaleWrites() {
        for (long id : new long[]{0, -1, 99}) {
            var sale = sale();
            sale.setCustomerId(id);
            assertThrows(InvalidSaleException.class, () -> service.processSale(sale));
        }
        verify(products, never()).changeVariantStock(anyLong(), anyLong());
        verify(sales, never()).save(any());
        verify(customers, never()).save(any());
    }

    @Test void oversizedCustomerFieldsAreRejectedInTheUseCase() {
        var sale = sale();
        sale.setCustomerName("a".repeat(256));
        assertThrows(InvalidSaleException.class, () -> service.processSale(sale));
        sale.setCustomerName("Cliente");
        sale.setCustomerPhone("1".repeat(256));
        assertThrows(InvalidSaleException.class, () -> service.processSale(sale));
        verifyNoInteractions(customers, sales);
    }

    @Test void replayDoesNotAttachOrCountTheCustomerAgain() {
        var key = UUID.randomUUID();
        var saved = sale();
        saved.setCustomerId(12L);
        var request = sale();
        request.setUserId(7L);
        when(sales.claimRequest(7L, key, "hash")).thenReturn(Optional.of(saved));
        assertSame(saved, service.processSale(request, key, "hash"));
        verifyNoInteractions(customers);
        verify(products, never()).changeVariantStock(anyLong(), anyLong());
    }

    private Sale sale() {
        var sale = new Sale();
        sale.setPaymentType(PaymentType.CASH);
        sale.setItems(List.of(new SaleItem(null, 77L, BigDecimal.TEN, 2, null)));
        return sale;
    }
}
