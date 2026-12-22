package nl.fpixel.loader;

import java.lang.instrument.ClassFileTransformer;
import java.security.ProtectionDomain;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

/**
 * Minimal pure-ASM bytecode hooks for unobfuscated Minecraft 26.3:
 * 1. Gui.setScreen(Screen) -> routes TitleScreen / inventory / chest / shulker through FPixelClientHooks.onSetScreen
 * 2. JoinMultiplayerScreen.init() -> calls FPixelClientHooks.onMultiplayerInit before RETURN
 * 3. AbstractContainerScreen.extractContents(...) -> draws universal FPixel dark frame for all interactable blocks
 * 4. AbstractRecipeBookScreen.init() -> opens Recipe Book by default on first open per screen type
 */
public final class FPixelClassTransformer implements ClassFileTransformer {
    private static final String TARGET_GUI = "net/minecraft/client/gui/Gui";
    private static final String TARGET_MULTIPLAYER = "net/minecraft/client/gui/screens/multiplayer/JoinMultiplayerScreen";
    private static final String TARGET_CONTAINER_SCREEN = "net/minecraft/client/gui/screens/inventory/AbstractContainerScreen";
    private static final String TARGET_RECIPE_BOOK_SCREEN = "net/minecraft/client/gui/screens/inventory/AbstractRecipeBookScreen";
    private static final String HOOKS_OWNER = "nl/fpixel/loader/FPixelClientHooks";

    @Override
    public byte[] transform(
        ClassLoader loader,
        String className,
        Class<?> classBeingRedefined,
        ProtectionDomain protectionDomain,
        byte[] classfileBuffer
    ) {
        if (TARGET_GUI.equals(className)) {
            return transformGui(classfileBuffer);
        }
        if (TARGET_MULTIPLAYER.equals(className)) {
            return transformMultiplayerScreen(classfileBuffer);
        }
        if (TARGET_CONTAINER_SCREEN.equals(className)) {
            return transformAbstractContainerScreen(classfileBuffer);
        }
        if (TARGET_RECIPE_BOOK_SCREEN.equals(className)) {
            return transformAbstractRecipeBookScreen(classfileBuffer);
        }
        return null;
    }

    static byte[] transformGui(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("setScreen".equals(name) && "(Lnet/minecraft/client/gui/screens/Screen;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "onSetScreen",
                                "(Lnet/minecraft/client/gui/screens/Screen;)Lnet/minecraft/client/gui/screens/Screen;",
                                false
                            );
                            super.visitVarInsn(Opcodes.ASTORE, 1);
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformMultiplayerScreen(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("init".equals(name) && "()V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    HOOKS_OWNER,
                                    "onMultiplayerInit",
                                    "(Lnet/minecraft/client/gui/screens/multiplayer/JoinMultiplayerScreen;)V",
                                    false
                                );
                            }
                            super.visitInsn(opcode);
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformAbstractContainerScreen(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("extractContents".equals(name)
                    && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            super.visitVarInsn(Opcodes.ALOAD, 0);
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitVarInsn(Opcodes.ILOAD, 2);
                            super.visitVarInsn(Opcodes.ILOAD, 3);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "onBeforeContainerContents",
                                "(Lnet/minecraft/client/gui/screens/inventory/AbstractContainerScreen;Lnet/minecraft/client/gui/GuiGraphicsExtractor;II)V",
                                false
                            );
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformAbstractRecipeBookScreen(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("init".equals(name) && "()V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    HOOKS_OWNER,
                                    "onRecipeBookScreenInit",
                                    "(Lnet/minecraft/client/gui/screens/inventory/AbstractRecipeBookScreen;)V",
                                    false
                                );
                            }
                            super.visitInsn(opcode);
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }
}
