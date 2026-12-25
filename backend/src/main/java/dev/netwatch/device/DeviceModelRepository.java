package dev.netwatch.device;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface DeviceModelRepository extends JpaRepository<DeviceModel, Long> {

    boolean existsByNameAndIdNot(String name, Long id);

    /** Satırı kilitler: aynı anda gelen iki kayıt birbirinin değerlerini karıştıramaz. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select m from DeviceModel m where m.id = :id")
    Optional<DeviceModel> findForUpdate(Long id);
}
