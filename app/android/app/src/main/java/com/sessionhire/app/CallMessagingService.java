package com.sessionhire.app;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** What Firebase brings the app: a call for the Lock Screen is drawn here (ADR 0346), and anything else goes to the notifications plugin as before. */
public class CallMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        if (!CallCards.handle(this, message.getData())) super.onMessageReceived(message);
    }
}
