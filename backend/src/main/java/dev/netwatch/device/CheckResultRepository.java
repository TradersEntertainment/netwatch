package dev.netwatch.device;

import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface CheckResultRepository extends JpaRepository<CheckResult, Long> {

    List<CheckResult> findByDeviceIdOrderByCheckedAtDescIdDesc(Long deviceId, Limit limit);

    @Modifying
    @Query("delete from CheckResult r where r.checkedAt < :before")
    int deleteOlderThan(Instant before);
}
