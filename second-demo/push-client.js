/*
  SECOND PWA push client

  使い方（既存の Supabase クライアント変数名に合わせて置き換える）:
    await SecondPush.enableNotifications(supabaseClient, 'VAPID_PUBLIC_KEY');
    await SecondPush.requestCheckout(supabaseClient, receiptId);
*/
(function () {
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  async function enableNotifications(supabaseClient, vapidPublicKey) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('このブラウザはプッシュ通知に対応していません');
    }
    if (!('Notification' in window)) {
      throw new Error('この端末では通知を利用できません');
    }
    if (!isStandalone()) {
      throw new Error('ホーム画面に追加したアイコンから開いて、通知を許可してください');
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('通知が許可されませんでした');
    }

    const registration = await navigator.serviceWorker.register('./service-worker.js');
    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const { data, error } = await supabaseClient.rpc(
      'second_register_push_subscription',
      {
        p_subscription: subscription.toJSON(),
        p_user_agent: navigator.userAgent,
      }
    );
    if (error) throw error;
    return data;
  }

  async function requestCheckout(supabaseClient, receiptId) {
    const { data, error } = await supabaseClient.rpc('second_request_checkout', {
      p_receipt_id: receiptId,
    });
    if (error) throw error;
    return data;
  }

  async function completeCheckoutRequest(supabaseClient, requestId) {
    const { data, error } = await supabaseClient.rpc(
      'second_complete_checkout_request',
      { p_request_id: requestId }
    );
    if (error) throw error;
    return data;
  }

  async function pendingCheckoutReceipts(supabaseClient) {
    const { data, error } = await supabaseClient.rpc(
      'second_pending_checkout_receipts'
    );
    if (error) throw error;
    return data;
  }

  window.SecondPush = {
    enableNotifications,
    requestCheckout,
    completeCheckoutRequest,
    pendingCheckoutReceipts,
    isStandalone,
  };
})();
