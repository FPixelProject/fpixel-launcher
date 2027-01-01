package nl.fpixel.loader;

import java.util.Locale;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.Model;
import net.minecraft.client.model.QuadrupedModel;
import net.minecraft.client.model.VillagerLikeModel;
import net.minecraft.client.model.animal.golem.IronGolemModel;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.model.geom.PartNames;
import net.minecraft.client.model.monster.creeper.CreeperModel;
import net.minecraft.client.model.monster.spider.SpiderModel;
import net.minecraft.client.renderer.entity.state.LivingEntityRenderState;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.Pose;

/**
 * Native FPixel v3 procedural mob animation engine (Fresh-Animations-style secondary motion).
 * Runs directly on unobfuscated Minecraft 26.3 ModelPart trees right after Model.setupAnim(...)
 * with zero OptiFine/CEM/Fabric dependencies and zero per-frame allocations.
 */
public final class FPixelMobAnimations {
    private FPixelMobAnimations() {}

    public static void apply(Model<?> model, Object stateObj) {
        if (model == null || !(stateObj instanceof LivingEntityRenderState state)) {
            return;
        }
        try {
            if (state.entityType == EntityTypes.PLAYER
                || state.deathTime > 0.0f
                || state.isInvisible
                || state.hasPose(Pose.SLEEPING)) {
                return;
            }

            ModelPart root = model.root();
            if (root == null) {
                return;
            }

            float age = state.ageInTicks;
            float walkPos = state.walkAnimationPos;
            float walkAmt = Math.min(1.0f, Math.max(0.0f, state.walkAnimationSpeed));
            float babyBoost = state.isBaby ? 1.25f : 1.0f;

            String typeId = state.entityType != null
                ? state.entityType.getDescriptionId().toLowerCase(Locale.ROOT)
                : "";

            ModelPart head = findPart(root, PartNames.HEAD);
            ModelPart body = findPart(root, PartNames.BODY);
            ModelPart nose = findNested(root, head, PartNames.NOSE);
            ModelPart arms = findNested(root, body, PartNames.ARMS);
            ModelPart leftArm = findNested(root, body, PartNames.LEFT_ARM);
            ModelPart rightArm = findNested(root, body, PartNames.RIGHT_ARM);
            ModelPart leftWing = findNested(root, body, PartNames.LEFT_WING);
            ModelPart rightWing = findNested(root, body, PartNames.RIGHT_WING);
            ModelPart leftEar = findNested(root, head, PartNames.LEFT_EAR);
            ModelPart rightEar = findNested(root, head, PartNames.RIGHT_EAR);
            ModelPart tail = findNested(root, body, PartNames.TAIL);

            // 1. Universal organic breathing & curious idle head tilt
            float breathRate = (model instanceof CreeperModel) ? 0.16f : 0.105f;
            float breath = Mth.sin(age * breathRate);
            float headYawRad = Mth.clamp(state.yRot, -70.0f, 70.0f) * Mth.DEG_TO_RAD;

            if (head != null) {
                float curiousTilt = -headYawRad * 0.12f;
                float idleSway = Mth.sin(age * 0.045f + 0.8f) * 0.032f;
                head.zRot += curiousTilt + idleSway;
                head.xRot += Mth.sin(age * breathRate - 0.5f) * 0.018f;
            }

            if (body != null && !(model instanceof SpiderModel)) {
                float scaleAmp = (model instanceof CreeperModel) ? 0.032f : 0.018f;
                float bScale = 1.0f + breath * scaleAmp;
                body.xScale *= bScale;
                body.yScale *= (1.0f + breath * (scaleAmp * 0.6f));
                body.zScale *= bScale;
            }

            // 2. Water bob & hurt recoil
            if (state.isInWater) {
                root.y += Mth.sin(age * 0.18f) * 0.45f;
                root.zRot += Mth.cos(age * 0.11f) * 0.03f;
            }
            if (state.hasRedOverlay) {
                float recoil = Mth.sin(age * 1.4f) * 0.08f;
                root.zRot += recoil;
                if (head != null) {
                    head.xRot -= 0.16f;
                }
            }

            // 3. Archetype-specific Fresh-Animations-style secondary motion
            if (model instanceof VillagerLikeModel || (nose != null && arms != null)) {
                applyVillagerMotion(root, head, body, nose, arms, age, walkPos, walkAmt, babyBoost, breath);
            } else if (model instanceof CreeperModel) {
                applyCreeperMotion(root, head, body, age, walkPos, walkAmt, breath);
            } else if (model instanceof IronGolemModel) {
                applyIronGolemMotion(root, head, body, leftArm, rightArm, age, walkPos, walkAmt, breath);
            } else if (model instanceof SpiderModel) {
                applySpiderMotion(root, head, body, age, walkPos, walkAmt);
            } else if (leftWing != null && rightWing != null) {
                applyBirdMotion(root, head, body, leftWing, rightWing, age, walkPos, walkAmt, babyBoost);
            } else if (model instanceof HumanoidModel<?>) {
                applyHumanoidMotion(root, head, body, leftArm, rightArm, typeId, age, walkPos, walkAmt, babyBoost);
            } else if (model instanceof QuadrupedModel<?> || tail != null || leftEar != null || rightEar != null) {
                applyQuadrupedMotion(root, head, body, leftEar, rightEar, tail, age, walkPos, walkAmt, babyBoost);
            } else {
                // Gentle universal walk bounce for any other living mob (slimes, frogs, fish, etc.)
                if (walkAmt > 0.01f) {
                    root.y -= Math.abs(Mth.sin(walkPos * 0.6662f)) * 0.65f * walkAmt * babyBoost;
                    root.zRot += Mth.sin(walkPos * 0.6662f) * 0.04f * walkAmt;
                }
            }
        } catch (Throwable ignored) {
            // Never allow cosmetic animations to break entity rendering
        }
    }

    private static void applyVillagerMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        ModelPart nose,
        ModelPart arms,
        float age,
        float walkPos,
        float walkAmt,
        float babyBoost,
        float breath
    ) {
        float stride = Mth.sin(walkPos * 0.6662f);
        float bounce = Math.abs(stride) * 1.15f * walkAmt * babyBoost;
        root.y -= bounce;

        if (body != null) {
            body.zRot += stride * 0.045f * walkAmt;
            body.xRot += 0.04f * walkAmt;
        }
        if (head != null) {
            head.y -= bounce * 0.15f;
            head.xRot += Mth.cos(walkPos * 1.3324f) * 0.06f * walkAmt;
            head.zRot += stride * 0.05f * walkAmt;
        }
        if (nose != null) {
            // Subtle expressive villager nose wiggle on idle & stride
            nose.zRot += Mth.sin(age * 0.09f) * 0.045f + stride * 0.06f * walkAmt;
            nose.xRot += Mth.cos(walkPos * 1.3324f) * 0.05f * walkAmt;
        }
        if (arms != null) {
            arms.xRot += breath * 0.03f + Mth.cos(walkPos * 1.3324f) * 0.09f * walkAmt;
            arms.zRot += stride * 0.035f * walkAmt;
            arms.y -= Math.abs(stride) * 0.45f * walkAmt;
        }
    }

    private static void applyHumanoidMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        ModelPart leftArm,
        ModelPart rightArm,
        String typeId,
        float age,
        float walkPos,
        float walkAmt,
        float babyBoost
    ) {
        boolean isZombie = typeId.contains("zombie") || typeId.contains("husk") || typeId.contains("drowned");
        boolean isSkeleton = typeId.contains("skeleton") || typeId.contains("stray") || typeId.contains("bogged");

        float stride = Mth.sin(walkPos * 0.6662f);
        float dbl = Mth.cos(walkPos * 1.3324f);

        if (isZombie) {
            // Shambling asymmetrical lurch & alternating reach sway
            root.y -= Math.abs(stride) * 1.1f * walkAmt * babyBoost;
            if (body != null) {
                body.xRot += 0.09f + 0.08f * walkAmt;
                body.zRot += stride * 0.09f * walkAmt;
            }
            if (head != null) {
                head.zRot += 0.14f + stride * 0.08f * walkAmt;
                head.xRot += dbl * 0.07f * walkAmt;
            }
            if (leftArm != null) {
                leftArm.xRot += Mth.sin(age * 0.09f) * 0.08f + stride * 0.12f * walkAmt;
            }
            if (rightArm != null) {
                rightArm.xRot += Mth.sin(age * 0.09f + 1.4f) * 0.08f - stride * 0.12f * walkAmt;
            }
        } else if (isSkeleton) {
            // Crisp rattle stride & alert head tilt
            root.y -= Math.abs(stride) * 0.9f * walkAmt * babyBoost;
            if (body != null) {
                body.zRot += stride * 0.06f * walkAmt;
                body.xRot += 0.05f * walkAmt;
            }
            if (head != null) {
                head.yRot += Mth.sin(age * 0.07f) * 0.06f;
                head.xRot += dbl * 0.08f * walkAmt;
            }
        } else {
            // General non-player humanoids (piglins, pillagers, witches, endermen, etc.)
            root.y -= Math.abs(stride) * 0.85f * walkAmt * babyBoost;
            if (body != null) {
                body.zRot += stride * 0.045f * walkAmt;
                body.xRot += 0.04f * walkAmt;
            }
            if (head != null) {
                head.xRot += dbl * 0.045f * walkAmt;
            }
        }
    }

    private static void applyCreeperMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        float age,
        float walkPos,
        float walkAmt,
        float breath
    ) {
        float stride = Mth.sin(walkPos * 0.6662f);
        // Stealthy forward stalk + bouncy 4-leg waddle
        root.y -= Math.abs(stride) * 0.85f * walkAmt;
        if (body != null) {
            body.zRot += stride * 0.065f * walkAmt;
            body.xRot += 0.06f * walkAmt;
        }
        if (head != null) {
            head.xRot += 0.05f * walkAmt + Mth.cos(walkPos * 1.3324f) * 0.06f * walkAmt;
            head.zRot += -stride * 0.055f * walkAmt + Mth.sin(age * 0.08f) * 0.04f;
        }
    }

    private static void applyQuadrupedMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        ModelPart leftEar,
        ModelPart rightEar,
        ModelPart tail,
        float age,
        float walkPos,
        float walkAmt,
        float babyBoost
    ) {
        float stride = Mth.sin(walkPos * 0.6662f);
        float dbl = Mth.cos(walkPos * 1.3324f);

        // Lively trot/gallop bounce
        root.y -= Math.abs(stride) * 1.15f * walkAmt * babyBoost;
        if (body != null) {
            body.zRot += stride * 0.05f * walkAmt;
            body.xRot += dbl * 0.045f * walkAmt;
        }
        if (head != null) {
            head.xRot += dbl * 0.075f * walkAmt + Mth.sin(age * 0.05f) * 0.03f;
            head.zRot += stride * 0.045f * walkAmt;
        }
        // Subtle organic ear perk & twitch
        float twitch = Mth.sin(age * 0.27f);
        if (twitch > 0.92f) {
            float perk = (twitch - 0.92f) * 2.2f;
            if (leftEar != null) leftEar.zRot -= perk;
            if (rightEar != null) rightEar.zRot += perk;
        }
        // Expressive tail wag (gentle when idle, lively when trotting)
        if (tail != null) {
            float wagSpeed = 0.14f + walkAmt * 0.18f;
            float wagAmp = 0.12f + walkAmt * 0.26f;
            tail.yRot += Mth.sin(age * wagSpeed + walkPos * 0.4f) * wagAmp;
            tail.zRot += Mth.cos(age * wagSpeed * 0.7f) * (wagAmp * 0.35f);
        }
    }

    private static void applyBirdMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        ModelPart leftWing,
        ModelPart rightWing,
        float age,
        float walkPos,
        float walkAmt,
        float babyBoost
    ) {
        float stride = Mth.sin(walkPos * 0.85f);
        root.y -= Math.abs(stride) * 0.8f * walkAmt * babyBoost;

        if (body != null) {
            body.zRot += stride * 0.08f * walkAmt;
        }
        if (head != null) {
            // Classic snappy chicken/parrot head-bob on every step
            head.z += Mth.cos(walkPos * 1.7f) * 0.55f * walkAmt;
            head.xRot += Mth.cos(walkPos * 1.7f) * 0.12f * walkAmt;
            head.zRot += Mth.sin(age * 0.08f) * 0.05f;
        }
        float wingFlutter = (0.04f + walkAmt * 0.22f) * Math.abs(Mth.sin(age * 0.45f + walkPos * 0.9f));
        leftWing.zRot -= wingFlutter;
        rightWing.zRot += wingFlutter;
    }

    private static void applySpiderMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        float age,
        float walkPos,
        float walkAmt
    ) {
        float skitter = Mth.sin(walkPos * 1.25f);
        root.y -= Math.abs(skitter) * 0.7f * walkAmt;
        if (body != null) {
            body.zRot += skitter * 0.055f * walkAmt;
            body.xRot += Mth.sin(age * 0.12f) * 0.03f;
        }
        if (head != null) {
            head.zRot -= skitter * 0.05f * walkAmt;
        }
    }

    private static void applyIronGolemMotion(
        ModelPart root,
        ModelPart head,
        ModelPart body,
        ModelPart leftArm,
        ModelPart rightArm,
        float age,
        float walkPos,
        float walkAmt,
        float breath
    ) {
        float stomp = Mth.sin(walkPos * 0.5f);
        root.y -= Math.abs(stomp) * 0.95f * walkAmt;
        if (body != null) {
            body.zRot += stomp * 0.055f * walkAmt;
            body.xRot += 0.035f * walkAmt + breath * 0.015f;
        }
        if (head != null) {
            head.zRot -= stomp * 0.04f * walkAmt;
        }
        if (leftArm != null) {
            leftArm.zRot -= 0.025f * (1.0f + breath * 0.5f);
        }
        if (rightArm != null) {
            rightArm.zRot += 0.025f * (1.0f + breath * 0.5f);
        }
    }

    private static ModelPart findPart(ModelPart root, String name) {
        return root.hasChild(name) ? root.getChild(name) : null;
    }

    private static ModelPart findNested(ModelPart root, ModelPart parent, String name) {
        if (root.hasChild(name)) {
            return root.getChild(name);
        }
        if (parent != null && parent.hasChild(name)) {
            return parent.getChild(name);
        }
        return null;
    }
}
