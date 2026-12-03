package com.leitordepdf.app;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Ponte JavaScript ⇄ {@link ReaderPlaybackService}.
 *
 * JS: ReaderService.start({ title, playing }), ReaderService.update({ title?, text?, playing? }),
 *     ReaderService.stop(), ReaderService.addListener('action', ({ action }) => ...)
 *     action = 'play' | 'pause' | 'next' | 'prev' | 'stop'
 */
@CapacitorPlugin(name = "ReaderService")
public class ReaderServicePlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        ReaderPlaybackService.listener = action -> {
            JSObject data = new JSObject();
            data.put("action", action);
            notifyListeners("action", data, true);
        };
    }

    @PluginMethod
    public void start(PluginCall call) {
        ReaderPlaybackService running = ReaderPlaybackService.instance;
        if (running != null) {
            applyTo(running, call);
            call.resolve();
            return;
        }
        Intent intent = new Intent(getContext(), ReaderPlaybackService.class).setAction(ReaderPlaybackService.ACTION_UPDATE);
        intent.putExtra("title", call.getString("title", "Leitura"));
        intent.putExtra("playing", call.getBoolean("playing", true));
        if (call.hasOption("text")) intent.putExtra("text", call.getString("text"));
        try {
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não foi possível iniciar a leitura em segundo plano: " + e.getMessage());
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        ReaderPlaybackService running = ReaderPlaybackService.instance;
        if (running != null) applyTo(running, call);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ReaderPlaybackService.class));
        call.resolve();
    }

    private void applyTo(ReaderPlaybackService service, PluginCall call) {
        final String title = call.hasOption("title") ? call.getString("title") : null;
        final String text = call.hasOption("text") ? call.getString("text") : null;
        final Boolean playing = call.hasOption("playing") ? call.getBoolean("playing") : null;
        main.post(() -> service.apply(title, text, playing));
    }

    @Override
    protected void handleOnDestroy() {
        ReaderPlaybackService.listener = null;
        super.handleOnDestroy();
    }
}
