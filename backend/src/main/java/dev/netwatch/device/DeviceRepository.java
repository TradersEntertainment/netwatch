package dev.netwatch.device;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface DeviceRepository extends JpaRepository<Device, Long> {

    boolean existsByNameAndIdNot(String name, Long id);

    @Query("select count(d) from Device d where d.model.id = :modelId")
    long countUsing(Long modelId);

    /** Modelin okunacak yerleri değişti: eski değerler silinir, cihazlar hemen yeniden okunur. */
    @Modifying
    @Query("update Device d set d.lastValues = null, d.lastReadAt = null, d.nextCheckAt = :now"
            + " where d.model.id = :modelId")
    void forgetValues(Long modelId, Instant now);

    @Query("select d.id from Device d where d.enabled and d.nextCheckAt <= :now")
    List<Long> findDue(Instant now);

    /** Satırı kilitler: kullanıcı ayarı değiştirirken kontrol sonucu üstüne yazamaz. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from Device d where d.id = :id")
    Optional<Device> findForUpdate(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from Device d where d.model.id = :modelId order by d.id")
    List<Device> findUsingForUpdate(Long modelId);
}
