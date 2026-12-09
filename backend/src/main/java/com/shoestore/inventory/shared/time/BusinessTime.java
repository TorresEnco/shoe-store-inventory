package com.shoestore.inventory.shared.time;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;

/** Sales and variant age use local calendar timestamps in Lima. */
public final class BusinessTime {
    public static final ZoneId ZONE = ZoneId.of("America/Lima");

    private BusinessTime() {}

    public static LocalDateTime now() {
        return LocalDateTime.now(ZONE).truncatedTo(ChronoUnit.MICROS);
    }
}
