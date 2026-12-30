// web/shared/sw-unregister-legacy.js
// 旧バージョン・別スコープのService Workerが残っていれば解除する。
// 各アプリの<head>最上部から <script src="../shared/sw-unregister-legacy.js"></script>
// で読み込む（同期scriptなのでinline版と同じタイミングで実行される）。
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function (rs) {
    rs.forEach(function (r) {
      var active = r.active && r.active.scriptURL;
      if (!active || active.indexOf('/service-worker.js') === -1) r.unregister();
    });
  });

  // 通信できない・遅いときにService Workerが保存版を返したら、画面の上に知らせる。
  // 全アプリが読み込む唯一の共通スクリプトなので、ここに置いている。
  navigator.serviceWorker.addEventListener('message', function (e) {
    if (e.data !== 'showing-saved-copy' || document.getElementById('savedCopyNotice')) return;
    var bar = document.createElement('div');
    bar.id = 'savedCopyNotice';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'background:#fef3c7;color:#78350f;border-bottom:1px solid #fcd34d;' +
      'padding:10px 16px;font-size:14px;line-height:1.5;font-weight:600;';
    bar.textContent = '⚠ 通信が遅いか、つながらないため、前回保存した内容を表示しています。最新でない可能性があります。通信のよい場所で開き直してください。';
    document.body.prepend(bar);
  });
}
