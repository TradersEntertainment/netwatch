package dev.netwatch.read;

import dev.netwatch.check.CheckTarget;
import java.io.IOException;

/** Cihazdan değer okur, hiçbir şey yazmaz. */
interface ValueReader {

    Session open(CheckTarget device) throws IOException;

    /** Bir cihaza art arda sorulan sorular */
    interface Session extends AutoCloseable {

        ReadOutcome read(ReadPoint point) throws Exception;

        @Override
        default void close() {}
    }
}
