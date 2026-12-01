package com.shoestore.inventory.product.infrastructure.adapters.out.persistence.repository;

import com.shoestore.inventory.product.infrastructure.adapters.out.persistence.entity.ProductJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;

import java.util.List;

public interface SpringDataProductRepository extends JpaRepository<ProductJpaEntity, Long> {

	@Override
	@EntityGraph(attributePaths = { "category", "brand", "variants", "variants.color" })
	List<ProductJpaEntity> findAll();
}
