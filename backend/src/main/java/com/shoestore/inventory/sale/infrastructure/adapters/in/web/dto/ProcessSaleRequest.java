package com.shoestore.inventory.sale.infrastructure.adapters.in.web.dto;

import com.shoestore.inventory.sale.domain.model.PaymentType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ProcessSaleRequest(
		@Positive Long customerId,
		@Size(max = 255) String customerName,
		@Size(max = 255) String customerPhone,
		@NotNull PaymentType paymentType,
		@jakarta.validation.constraints.NotEmpty List<@NotNull @Valid SaleItemRequest> items) {
}
