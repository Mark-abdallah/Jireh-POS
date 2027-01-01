// تحديث البرنامج من صفحة النسخ على GitHub (نفس العنوان اللي في package.json ← build.publish).
// الملف بيتراجع بالبصمة بتاعته قبل ما يتسطب، والداتا وكود التفعيل في فولدر تاني فمبيتلمسوش
const plain = (e) => {
  const text = `${e?.code || ''} ${e?.message || e}`;
  if (/ERR_INTERNET|ERR_NAME|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED|ERR_PROXY|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(text)) return 'مفيش نت على الجهاز ده دلوقتي — اتأكد من النت وجرّب تاني';
  if (/sha512|checksum/i.test(text)) return 'ملف التحديث منزلش سليم فمتسطبش — جرّب تاني';
  if (/ENOSPC/i.test(text)) return 'مفيش مساحة كفاية على الجهاز لتنزيل التحديث';
  if (/latest\.yml|\b404\b|\b403\b|ERR_UPDATER/i.test(text)) return 'صفحة النسخ مردتش — جرّب كمان شوية';
  return null;
};

module.exports = ({ version, installed, refuse, prepare, load = () => require('electron-updater').autoUpdater }) => {
  let updater = null;
  let latest = null; // { version, size }
  let busy = null; // 'check' | 'download' | 'install'
  let percent = 0;
  const get = () => {
    if (!installed) refuse('التحديث بيشتغل من البرنامج المتسطب بس');
    if (updater) return updater;
    updater = load();
    // مفيش حاجة بتنزل ولا بتتسطب غير لما حد يدوس
    Object.assign(updater, { autoDownload: false, autoInstallOnAppQuit: false, allowDowngrade: false, allowPrerelease: false });
    updater.logger = null;
    updater.on('download-progress', (p) => { percent = Math.floor(p.percent || 0); });
    updater.on('error', () => {}); // الخطأ بيرجع من العملية نفسها
    return updater;
  };
  const info = () => ({ version, installed, latest: latest?.version || null, size: latest?.size || 0, available: !!latest && latest.version !== version, busy, percent });
  const during = async (what, fn) => {
    if (busy) refuse(busy === 'check' ? 'البرنامج بيدوّر على تحديث دلوقتي' : 'التحديث شغال بالفعل');
    busy = what;
    try { return await fn(); } catch (e) {
      busy = null;
      if (e.userMessage) throw e;
      const text = plain(e);
      if (text) refuse(text);
      throw e;
    }
  };
  let checking = null; // لو البرنامج بيدوّر لوحده وحد فتح الصفحة، الاتنين بياخدوا نفس الرد
  const look = () => during('check', async () => {
    const found = await get().checkForUpdates();
    latest = found?.isUpdateAvailable ? { version: found.updateInfo.version, size: found.updateInfo.files?.[0]?.size || 0 } : { version, size: 0 };
    busy = null;
    return info();
  });
  const check = () => (checking ||= look().finally(() => { checking = null; }));
  return {
    info,
    check,
    // لوحده في الخلفية: من غير نت أو والتحديث شغال بيسكت، ويجرب المرة الجاية
    quietCheck: async () => { if (installed && !busy) await check().catch(() => {}); },
    install: () => during('download', async () => {
      if (!info().available) refuse('انت على آخر نسخة');
      percent = 0;
      await get().downloadUpdate();
      busy = 'install';
      percent = 100;
      await prepare(version, latest.version); // نسخة احتياطي من الداتا قبل ما البرنامج يقفل
      // الرد يوصل للشاشة الأول، وبعدها البرنامج يقفل ويتسطب ويفتح لوحده
      setTimeout(() => updater.quitAndInstall(false, true), 1200);
      return info();
    }),
  };
};
