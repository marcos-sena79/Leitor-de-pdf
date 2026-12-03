package com.leitordepdf.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Serviço em primeiro plano usado enquanto o app lê o livro em voz alta.
 *
 * - Mantém o app ativo com a tela bloqueada (o Android não "congela" o app);
 * - Mostra a notificação "Lendo agora" com voltar / play-pausa / avançar / fechar;
 * - Recebe os botões do fone de ouvido e da tela de bloqueio (MediaSession).
 *
 * As ações são repassadas para o JavaScript pelo {@link ReaderServicePlugin}.
 */
public class ReaderPlaybackService extends Service {

    public interface Listener {
        void onAction(String action);
    }

    static final String CHANNEL_ID = "leitura-em-voz-alta";
    static final int NOTIFICATION_ID = 4201;
    static final String ACTION_UPDATE = "com.leitordepdf.app.reader.UPDATE";
    static final String ACTION_COMMAND = "com.leitordepdf.app.reader.COMMAND";
    static final String EXTRA_COMMAND = "command";
    private static final long WAKE_LOCK_TIMEOUT_MS = 4L * 60 * 60 * 1000; // 4 horas

    static volatile Listener listener;
    static volatile ReaderPlaybackService instance;

    private MediaSession session;
    private PowerManager.WakeLock wakeLock;
    private boolean inForeground = false;
    private String title = "Leitura";
    private String text = "";
    private boolean playing = true;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createChannel();

        session = new MediaSession(this, "LeitorDePdf");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { dispatch("play"); }
            @Override public void onPause() { dispatch("pause"); }
            @Override public void onSkipToNext() { dispatch("next"); }
            @Override public void onSkipToPrevious() { dispatch("prev"); }
            @Override public void onStop() { dispatch("stop"); }
        });
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE));
        session.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LeitorDePdf:leitura");
        wakeLock.setReferenceCounted(false);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_COMMAND.equals(intent.getAction())) {
            dispatch(intent.getStringExtra(EXTRA_COMMAND));
            if (!inForeground) stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null) {
            if (intent.hasExtra("title")) title = intent.getStringExtra("title");
            if (intent.hasExtra("text")) text = intent.getStringExtra("text");
            if (intent.hasExtra("playing")) playing = intent.getBooleanExtra("playing", true);
        }
        refresh();
        return START_NOT_STICKY;
    }

    /** Atualiza título, frase atual e estado (chamado pelo plugin). */
    synchronized void apply(String newTitle, String newText, Boolean newPlaying) {
        if (newTitle != null) title = newTitle;
        if (newText != null) text = newText;
        if (newPlaying != null) playing = newPlaying;
        refresh();
    }

    private void refresh() {
        Notification notification = buildNotification();
        if (!inForeground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            inForeground = true;
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(NOTIFICATION_ID, notification);
        }

        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "Leitor de PDF")
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, text)
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
            .build());

        if (playing) wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
        else if (wakeLock.isHeld()) wakeLock.release();
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_book)
            .setContentTitle(title)
            .setContentText(text.isEmpty() ? (playing ? "Lendo em voz alta…" : "Pausado") : text)
            .setContentIntent(contentIntent)
            .setDeleteIntent(command("stop", 4))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(playing)
            .addAction(action(android.R.drawable.ic_media_previous, "Frase anterior", "prev", 1))
            .addAction(playing
                ? action(android.R.drawable.ic_media_pause, "Pausar", "pause", 2)
                : action(android.R.drawable.ic_media_play, "Continuar", "play", 2))
            .addAction(action(android.R.drawable.ic_media_next, "Próxima frase", "next", 3))
            .addAction(action(android.R.drawable.ic_menu_close_clear_cancel, "Fechar", "stop", 4))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        return b.build();
    }

    private PendingIntent command(String cmd, int requestCode) {
        Intent i = new Intent(this, ReaderPlaybackService.class)
            .setAction(ACTION_COMMAND)
            .putExtra(EXTRA_COMMAND, cmd);
        return PendingIntent.getService(this, requestCode, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification.Action action(int icon, String label, String cmd, int requestCode) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, command(cmd, requestCode)).build();
    }

    private void dispatch(String action) {
        if (action == null) return;
        Listener l = listener;
        if (l != null) l.onAction(action);
        if ("stop".equals(action)) stopSelf();
    }

    private void createChannel() {
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Leitura em voz alta", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Controles da leitura em voz alta");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(channel);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // o usuário fechou o app pela lista de recentes: para a leitura
        dispatch("stop");
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (session != null) {
            session.setActive(false);
            session.release();
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        inForeground = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
