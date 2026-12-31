// على التابلت مفيش Electron: نفس الواجهة بس عن طريق شبكة المحل
export const isTablet = !window.pos;

if (isTablet) {
  window.pos = {
    remote: true,
    call: async (name, args) => {
      if (name === 'connection') return { mode: 'tablet' };
      if (name === 'print') return null; // الطباعة بيعملها جهاز الكاشير
      if (name === 'printers') return []; // شاشة الإعدادات بتفتح من غير رسالة غلط
      // الملفات والطابعات والأكواد على جهاز الكاشير بس
      if (['printReport', 'exportReport', 'backup', 'importSheet', 'network', 'qrCodes', 'printQr', 'openQr', 'photoQr', 'exportCount', 'importCount', 'exportSales', 'exportTable', 'remoteAccess', 'saveRemoteAccess', 'connectTo', 'openCopy', 'licenseInfo', 'renewLicense'].includes(name)) {
        throw new Error('العملية دي من جهاز الكاشير بس');
      }
      let reply;
      try {
        const response = await fetch('/api', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: sessionStorage.getItem('token') || '' },
          body: JSON.stringify({ name, args }),
        });
        reply = await response.json();
      } catch {
        throw new Error('مفيش اتصال بجهاز الكاشير — اتأكد من الواي فاي');
      }
      if (reply.error) {
        // الجلسة انتهت (البرنامج اتقفل واتفتح): ارجع لشاشة الدخول
        if (reply.error === 'سجّل الدخول الأول') { sessionStorage.removeItem('token'); location.reload(); }
        throw new Error(reply.error);
      }
      if (reply.token) sessionStorage.setItem('token', reply.token);
      if (name === 'logout') sessionStorage.removeItem('token');
      return reply.data;
    },
  };
}
