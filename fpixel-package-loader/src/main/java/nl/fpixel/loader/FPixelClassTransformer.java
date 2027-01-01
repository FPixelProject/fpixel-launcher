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
 * 4. AbstractContainerScreen.extractSlots(...) -> draws crisp recessed dark voxel slots for all interactable blocks
 * 5. AbstractRecipeBookScreen.init() -> opens Recipe Book by default on first open per screen type
 * 6. RecipeBookComponent.extractRenderState(...) & updateScreenPosition(...) -> height-matched dark frame + clean gap
 * 7. ToastManager.addToast(...) -> silences false UNSECURE_SERVER_WARNING toast on FPixel Yggdrasil network
 * 8. LoadingOverlay.extractRenderState(...) -> renders animated FPixel startup splash & triggers API bootstrap
 * 9. Minecraft.tick() / runTick(boolean) -> drives native SDL3 controller engine
 */
public final class FPixelClassTransformer implements ClassFileTransformer {
    private static final String TARGET_GUI = "net/minecraft/client/gui/Gui";
    private static final String TARGET_MULTIPLAYER = "net/minecraft/client/gui/screens/multiplayer/JoinMultiplayerScreen";
    private static final String TARGET_CONTAINER_SCREEN = "net/minecraft/client/gui/screens/inventory/AbstractContainerScreen";
    private static final String TARGET_RECIPE_BOOK_SCREEN = "net/minecraft/client/gui/screens/inventory/AbstractRecipeBookScreen";
    private static final String TARGET_RECIPE_BOOK_COMPONENT = "net/minecraft/client/gui/screens/recipebook/RecipeBookComponent";
    private static final String TARGET_TOAST_MANAGER = "net/minecraft/client/gui/components/toasts/ToastManager";
    private static final String TARGET_LOADING_OVERLAY = "net/minecraft/client/gui/screens/LoadingOverlay";
    private static final String TARGET_MINECRAFT = "net/minecraft/client/Minecraft";
    private static final String TARGET_CHAT_COMPONENT = "net/minecraft/client/gui/components/ChatComponent";
    private static final String TARGET_CLIENT_PACKET_LISTENER = "net/minecraft/client/multiplayer/ClientPacketListener";
    private static final String TARGET_MODEL_FEATURE_RENDERER = "net/minecraft/client/renderer/feature/ModelFeatureRenderer";
    private static final String TARGET_LIVING_ENTITY_RENDERER = "net/minecraft/client/renderer/entity/LivingEntityRenderer";
    private static final String TARGET_HUD = "net/minecraft/client/gui/Hud";
    private static final String TARGET_CAMERA = "net/minecraft/client/Camera";
    private static final String TARGET_MOUSE_HANDLER = "net/minecraft/client/MouseHandler";
    private static final String HOOKS_OWNER = "nl/fpixel/loader/FPixelClientHooks";
    private static final String CONTROLLER_OWNER = "nl/fpixel/loader/FPixelControllerManager";
    private static final String MOB_ANIM_OWNER = "nl/fpixel/loader/FPixelMobAnimations";
    private static final String MINIMAP_OWNER = "nl/fpixel/loader/minimap/FPixelMinimapHud";
    private static final String ZOOM_OWNER = "nl/fpixel/loader/FPixelZoomManager";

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
        if (TARGET_RECIPE_BOOK_COMPONENT.equals(className)) {
            return transformRecipeBookComponent(classfileBuffer);
        }
        if (TARGET_TOAST_MANAGER.equals(className)) {
            return transformToastManager(classfileBuffer);
        }
        if (TARGET_LOADING_OVERLAY.equals(className)) {
            return transformLoadingOverlay(classfileBuffer);
        }
        if (TARGET_MINECRAFT.equals(className)) {
            return transformMinecraft(classfileBuffer);
        }
        if (TARGET_CHAT_COMPONENT.equals(className)) {
            return transformChatComponent(classfileBuffer);
        }
        if (TARGET_CLIENT_PACKET_LISTENER.equals(className)) {
            return transformClientPacketListener(classfileBuffer);
        }
        if (TARGET_MODEL_FEATURE_RENDERER.equals(className)) {
            return transformModelFeatureRenderer(classfileBuffer);
        }
        if (TARGET_LIVING_ENTITY_RENDERER.equals(className)) {
            return transformLivingEntityRenderer(classfileBuffer);
        }
        if (TARGET_HUD.equals(className)) {
            return transformHud(classfileBuffer);
        }
        if (TARGET_CAMERA.equals(className)) {
            return transformCamera(classfileBuffer);
        }
        if (TARGET_MOUSE_HANDLER.equals(className)) {
            return transformMouseHandler(classfileBuffer);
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
                if ("extractRenderState".equals(name)
                    && "(Lnet/minecraft/client/DeltaTracker;ZZ)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String mName, String mDesc, boolean isInterface) {
                            super.visitMethodInsn(opcode, owner, mName, mDesc, isInterface);
                            if (opcode == Opcodes.INVOKEVIRTUAL
                                && "net/minecraft/client/gui/screens/Screen".equals(owner)
                                && "extractRenderStateWithTooltipAndSubtitles".equals(mName)
                                && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V".equals(mDesc)) {
                                super.visitVarInsn(Opcodes.ALOAD, 7);
                                super.visitVarInsn(Opcodes.ILOAD, 5);
                                super.visitVarInsn(Opcodes.ILOAD, 6);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    CONTROLLER_OWNER,
                                    "renderVirtualCursor",
                                    "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;II)V",
                                    false
                                );
                            }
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
                if ("extractSlots".equals(name)
                    && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;II)V".equals(descriptor)) {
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
                                "onBeforeContainerSlots",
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

    static byte[] transformRecipeBookComponent(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("extractRenderState".equals(name)
                    && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            super.visitVarInsn(Opcodes.ALOAD, 0);
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "onBeforeRecipeBookRender",
                                "(Lnet/minecraft/client/gui/screens/recipebook/RecipeBookComponent;Lnet/minecraft/client/gui/GuiGraphicsExtractor;)V",
                                false
                            );
                        }
                    };
                }
                if ("updateScreenPosition".equals(name) && "(II)I".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.IRETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    HOOKS_OWNER,
                                    "adjustRecipeBookScreenX",
                                    "(ILnet/minecraft/client/gui/screens/recipebook/RecipeBookComponent;)I",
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

    static byte[] transformToastManager(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("addToast".equals(name) && "(Lnet/minecraft/client/gui/components/toasts/Toast;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            org.objectweb.asm.Label continueVanilla = new org.objectweb.asm.Label();
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "shouldSuppressToast",
                                "(Lnet/minecraft/client/gui/components/toasts/Toast;)Z",
                                false
                            );
                            super.visitJumpInsn(Opcodes.IFEQ, continueVanilla);
                            super.visitInsn(Opcodes.RETURN);
                            super.visitLabel(continueVanilla);
                            super.visitFrame(Opcodes.F_SAME, 0, null, 0, null);
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformLoadingOverlay(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("extractRenderState".equals(name)
                    && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitVarInsn(Opcodes.ILOAD, 2);
                                super.visitVarInsn(Opcodes.ILOAD, 3);
                                super.visitVarInsn(Opcodes.FLOAD, 4);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    "nl/fpixel/loader/FPixelSplashOverlay",
                                    "onAfterExtractRenderState",
                                    "(Lnet/minecraft/client/gui/screens/LoadingOverlay;Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V",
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

    static byte[] transformMinecraft(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("tick".equals(name) && "()V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    HOOKS_OWNER,
                                    "onClientTick",
                                    "(Lnet/minecraft/client/Minecraft;)V",
                                    false
                                );
                            }
                            super.visitInsn(opcode);
                        }
                    };
                }
                if ("runTick".equals(name) && "(Z)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitInsn(int opcode) {
                            if (opcode == Opcodes.RETURN) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    "nl/fpixel/loader/FPixelControllerManager",
                                    "onRenderFrame",
                                    "(Lnet/minecraft/client/Minecraft;)V",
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

    static byte[] transformChatComponent(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                boolean isPlayerMsg = "addPlayerMessage".equals(name)
                    && "(Lnet/minecraft/network/chat/Component;Lnet/minecraft/network/chat/MessageSignature;Lnet/minecraft/client/multiplayer/chat/GuiMessageTag;)V".equals(descriptor);
                boolean isSystemMsg = "addClientSystemMessage".equals(name)
                    && "(Lnet/minecraft/network/chat/Component;)V".equals(descriptor);
                if (isPlayerMsg || isSystemMsg) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "onChatMessage",
                                "(Lnet/minecraft/network/chat/Component;)V",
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

    static byte[] transformClientPacketListener(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("sendCommand".equals(name) && "(Ljava/lang/String;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            org.objectweb.asm.Label continueVanilla = new org.objectweb.asm.Label();
                            super.visitVarInsn(Opcodes.ALOAD, 1);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                HOOKS_OWNER,
                                "tryHandleClientCommand",
                                "(Ljava/lang/String;)Z",
                                false
                            );
                            super.visitJumpInsn(Opcodes.IFEQ, continueVanilla);
                            super.visitInsn(Opcodes.RETURN);
                            super.visitLabel(continueVanilla);
                            super.visitFrame(Opcodes.F_SAME, 0, null, 0, null);
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformModelFeatureRenderer(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("prepareModel".equals(name)
                    && "(Lnet/minecraft/client/renderer/feature/ModelFeatureRenderer$Submit;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String mName, String mDesc, boolean isInterface) {
                            super.visitMethodInsn(opcode, owner, mName, mDesc, isInterface);
                            if (opcode == Opcodes.INVOKEVIRTUAL
                                && "net/minecraft/client/model/Model".equals(owner)
                                && "setupAnim".equals(mName)
                                && "(Ljava/lang/Object;)V".equals(mDesc)) {
                                super.visitVarInsn(Opcodes.ALOAD, 3);
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(
                                    Opcodes.INVOKEVIRTUAL,
                                    "net/minecraft/client/renderer/feature/ModelFeatureRenderer$Submit",
                                    "state",
                                    "()Ljava/lang/Object;",
                                    false
                                );
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    MOB_ANIM_OWNER,
                                    "apply",
                                    "(Lnet/minecraft/client/model/Model;Ljava/lang/Object;)V",
                                    false
                                );
                            }
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformLivingEntityRenderer(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("submit".equals(name)
                    && "(Lnet/minecraft/client/renderer/entity/state/LivingEntityRenderState;Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/SubmitNodeCollector;Lnet/minecraft/client/renderer/state/level/CameraRenderState;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String mName, String mDesc, boolean isInterface) {
                            super.visitMethodInsn(opcode, owner, mName, mDesc, isInterface);
                            if (opcode == Opcodes.INVOKEVIRTUAL
                                && "net/minecraft/client/model/EntityModel".equals(owner)
                                && "setupAnim".equals(mName)
                                && "(Ljava/lang/Object;)V".equals(mDesc)) {
                                super.visitVarInsn(Opcodes.ALOAD, 0);
                                super.visitFieldInsn(
                                    Opcodes.GETFIELD,
                                    "net/minecraft/client/renderer/entity/LivingEntityRenderer",
                                    "model",
                                    "Lnet/minecraft/client/model/EntityModel;"
                                );
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    MOB_ANIM_OWNER,
                                    "apply",
                                    "(Lnet/minecraft/client/model/Model;Ljava/lang/Object;)V",
                                    false
                                );
                            }
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformHud(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("extractRenderState".equals(name)
                    && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String mName, String mDesc, boolean isInterface) {
                            super.visitMethodInsn(opcode, owner, mName, mDesc, isInterface);
                            if (opcode == Opcodes.INVOKEVIRTUAL
                                && TARGET_HUD.equals(owner)
                                && "extractBossOverlay".equals(mName)
                                && "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V".equals(mDesc)) {
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    MINIMAP_OWNER,
                                    "render",
                                    "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;)V",
                                    false
                                );
                                super.visitVarInsn(Opcodes.ALOAD, 1);
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    ZOOM_OWNER,
                                    "renderHudOverlay",
                                    "(Lnet/minecraft/client/gui/GuiGraphicsExtractor;)V",
                                    false
                                );
                            }
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformCamera(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("calculateFov".equals(name) && "(F)F".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String mName, String mDesc, boolean isInterface) {
                            super.visitMethodInsn(opcode, owner, mName, mDesc, isInterface);
                            if (opcode == Opcodes.INVOKEVIRTUAL
                                && TARGET_CAMERA.equals(owner)
                                && "modifyFovBasedOnDeathOrFluid".equals(mName)
                                && "(FF)F".equals(mDesc)) {
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    ZOOM_OWNER,
                                    "modifyFov",
                                    "(F)F",
                                    false
                                );
                            }
                        }
                    };
                }
                return mv;
            }
        };
        reader.accept(visitor, 0);
        return writer.toByteArray();
    }

    static byte[] transformMouseHandler(byte[] bytecode) {
        ClassReader reader = new ClassReader(bytecode);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        ClassVisitor visitor = new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ("turnPlayer".equals(name) && "(D)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitVarInsn(int opcode, int varIndex) {
                            if (opcode == Opcodes.DSTORE && varIndex == 11) {
                                super.visitMethodInsn(
                                    Opcodes.INVOKESTATIC,
                                    ZOOM_OWNER,
                                    "scaleSensitivity",
                                    "(D)D",
                                    false
                                );
                            }
                            super.visitVarInsn(opcode, varIndex);
                        }
                    };
                }
                if ("onScroll".equals(name) && "(JDD)V".equals(descriptor)) {
                    return new MethodVisitor(Opcodes.ASM9, mv) {
                        @Override
                        public void visitCode() {
                            super.visitCode();
                            org.objectweb.asm.Label continueVanilla = new org.objectweb.asm.Label();
                            super.visitVarInsn(Opcodes.DLOAD, 5);
                            super.visitMethodInsn(
                                Opcodes.INVOKESTATIC,
                                ZOOM_OWNER,
                                "tryConsumeScroll",
                                "(D)Z",
                                false
                            );
                            super.visitJumpInsn(Opcodes.IFEQ, continueVanilla);
                            super.visitInsn(Opcodes.RETURN);
                            super.visitLabel(continueVanilla);
                            super.visitFrame(Opcodes.F_SAME, 0, null, 0, null);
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
