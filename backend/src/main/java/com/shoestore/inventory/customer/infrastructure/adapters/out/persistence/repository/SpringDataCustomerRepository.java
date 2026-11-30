package com.shoestore.inventory.customer.infrastructure.adapters.out.persistence.repository;

import com.shoestore.inventory.customer.infrastructure.adapters.out.persistence.entity.CustomerJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface SpringDataCustomerRepository extends JpaRepository<CustomerJpaEntity, Long> {

	String METRICS = """
			select c.id, c.name, c.phone, c.created_at as "createdAt",
			       coalesce(sum(i.quantity), 0) as "totalPurchases"
			from customers c
			left join sales s on s.customer_id = c.id and s.status = 'COMPLETED'
			left join sale_items i on i.sale_id = s.id
			""";

	@Query(value = METRICS + """
			where position(lower(:query) in lower(coalesce(c.name, ''))) > 0
			   or position(lower(:query) in lower(coalesce(c.phone, ''))) > 0
			group by c.id order by c.name, c.id
			""", nativeQuery = true)
	List<CustomerMetrics> findWithMetrics(@Param("query") String query);

	@Query(value = METRICS + "where c.id = :id group by c.id", nativeQuery = true)
	Optional<CustomerMetrics> findByIdWithMetrics(@Param("id") Long id);

	interface CustomerMetrics {
		Long getId();
		String getName();
		String getPhone();
		Long getTotalPurchases();
		LocalDateTime getCreatedAt();
	}
}
