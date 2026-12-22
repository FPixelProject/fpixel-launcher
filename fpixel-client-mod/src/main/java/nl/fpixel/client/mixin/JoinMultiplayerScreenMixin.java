package nl.fpixel.client.mixin;

import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(JoinMultiplayerScreen.class)
public abstract class JoinMultiplayerScreenMixin extends Screen {
    protected JoinMultiplayerScreenMixin(Component title) {
        super(title);
    }

    @Inject(method = "init", at = @At("TAIL"))
    private void fpixel$hideDirectAndAddButtons(CallbackInfo ci) {
        for (GuiEventListener child : this.children()) {
            if (child instanceof AbstractWidget widget) {
                Component msg = widget.getMessage();
                boolean hide = false;
                if (msg.getContents() instanceof TranslatableContents tc) {
                    String key = tc.getKey();
                    hide = "selectServer.direct".equals(key) || "selectServer.add".equals(key);
                } else {
                    String plain = msg.getString();
                    hide = "Direct Connection".equalsIgnoreCase(plain)
                        || "Add Server".equalsIgnoreCase(plain);
                }
                if (hide) {
                    widget.visible = false;
                    widget.active = false;
                }
            }
        }
    }
}
