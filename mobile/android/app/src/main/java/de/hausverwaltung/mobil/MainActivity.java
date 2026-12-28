package de.hausverwaltung.mobil;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HvShareIntentPlugin.class);
        super.onCreate(savedInstanceState);
        dispatchShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchShareIntent(intent);
    }

    private void dispatchShareIntent(Intent intent) {
        if (getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("HvShareIntent");
        if (handle != null && handle.getInstance() instanceof HvShareIntentPlugin) {
            ((HvShareIntentPlugin) handle.getInstance()).handleShareIntent(intent);
        }
    }
}
