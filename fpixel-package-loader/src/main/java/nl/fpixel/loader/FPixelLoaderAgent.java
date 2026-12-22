package nl.fpixel.loader;

import java.lang.instrument.Instrumentation;

/**
 * Standalone FPixel Package Loader & Client API Java agent.
 * Zero dependency on Fabric, Forge, or Mixin.
 */
public final class FPixelLoaderAgent {
    private FPixelLoaderAgent() {}

    public static void premain(String agentArgs, Instrumentation inst) {
        inst.addTransformer(new FPixelClassTransformer(), false);
        System.out.println("[FPixelLoader] FPixel Package Loader v0.1.0 initialized");
    }
}
