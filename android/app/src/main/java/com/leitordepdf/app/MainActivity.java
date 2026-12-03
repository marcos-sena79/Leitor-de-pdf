package com.leitordepdf.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // plugin próprio do app: leitura em voz alta em segundo plano
        registerPlugin(ReaderServicePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
