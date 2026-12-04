package com.kaderbot.nova;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(XhybrisLocalAiPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
