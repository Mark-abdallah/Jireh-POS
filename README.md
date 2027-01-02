<div align="center">

<img src="electron/logo-color.png" alt="Jireh" width="220">

# Jireh POS

Café point of sale: orders, kitchen, table QR menu, stock, recipes, suppliers, payroll and accounting. Arabic and English.

### [⬇ Download for Windows 1.0.14 / تحميل البرنامج 1.0.14](https://github.com/Mark-abdallah/Jireh-POS/releases/download/v1.0.14/JirehPOS-Setup-1.0.14.exe)

🧪 [Development 1.0.14 / نسخة التجربة 1.0.14](https://github.com/Mark-abdallah/Jireh-POS/releases/download/dev/JirehPOS-Dev-Setup-1.0.14.exe) · [What's new / الجديد](https://github.com/Mark-abdallah/Jireh-POS/releases/tag/dev)

For testing only, not for the shop / للتجربة بس، مش لشغل الكافيه

Windows 10 or 11, 64-bit

</div>

## Install

Everything the program needs is inside the installer, including Node.js. There is nothing else to download.

1. Download and open `JirehPOS-Setup-1.0.14.exe`. It installs by itself and adds a desktop shortcut.
2. The installer is not code-signed yet, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**, only if you downloaded it from this page.
3. Write the shop's name and press **Send activation request**. The program opens by itself once whoever gave you the program approves. Without internet, send them the **machine code** on the screen and enter the activation code they send back. Each activation works on one computer only.
4. Choose **This is the café's main PC**, then sign in with the admin account. The admin creates everyone else's account and sets what each one can open in **Permissions**.

Phones and tablets need no installation or code. They open from the QR codes the program prints.

**Updates:** open **Settings → Program update** and press **Download and install**. The program closes for about a minute and opens again. Data and activation stay as they are. Version 1.0.0 has no update button, so install the new version over it once from the link above.

**Backups:** every day at 12:00 noon (the time can be changed) a copy is saved beside the database, and an encrypted one in a Google Drive folder if you choose one in **Settings → Remote access**.

<div dir="rtl">

## التسطيب

كل اللي البرنامج محتاجه موجود جوه ملف التسطيب، ومنه Node.js. مش محتاج تنزل اي حاجة تانية.

1. حمل ملف `JirehPOS-Setup-1.0.14.exe` وافتحه. هيتسطب لوحده ويحط ايقونة على سطح المكتب.
2. ممكن ويندوز يظهر رسالة «Windows protected your PC» لان الملف لسه من غير توقيع رقمي. دوس **More info** وبعدها **Run anyway**، بس لو محمله من الصفحة دي.
3. اكتب اسم الكافيه ودوس **ابعت طلب التفعيل**. البرنامج هيفتح لوحده اول ما اللي اداك البرنامج يوافق. لو مفيش نت، ابعتله **كود الجهاز** اللي على الشاشة واكتب كود التفعيل اللي هيبعتهولك. كل تفعيل بيشتغل على جهاز واحد بس.
4. اختار **ده جهاز الكافيه الاساسي**، وادخل بحساب الادمن. الادمن بيعمل حسابات الباقي ويحدد كل واحد يفتح ايه من **الصلاحيات**.

الموبايل والتابلت مش محتاجين تسطيب ولا كود، بيفتحوا من اكواد QR اللي البرنامج بيطبعها.

**التحديث:** افتح **الاعدادات ← تحديث البرنامج** ودوس **نزل وسطب التحديث**. البرنامج هيقفل حوالي دقيقة ويفتح لوحده، والداتا والتفعيل بيفضلوا زي ما هم. نسخة 1.0.0 مفيهاش الزرار، فسطب النسخة الجديدة فوقها مرة واحدة من اللينك اللي فوق.

**النسخ الاحتياطي:** كل يوم الساعة 12 الضهر (الساعة بتتغير من الاعدادات) بتتحفظ نسخة جنب الداتا، ونسخة مشفرة في فولدر Google Drive لو اخترته من **الاعدادات ← الدخول من بعيد**.

</div>

## For developers: run from source

Not needed to use the program. Only for changing its code. Needs [Node.js](https://nodejs.org) 22.12 or newer.

```
npm install
npm run dev
```

`npm test` runs the tests and `npm run dist` builds the installer in `release/`.

### Development and production

- **Development:** every change goes here first. Run the *Release installer* workflow from the working branch. It builds *Jireh POS Dev*, a separate program with its own data, and replaces the files of the `dev` release. The shop's program is not touched.
- **Production:** after the change is approved, merge the branch into `main` and run the same workflow from `main`.
- Raise `version` in `package.json` and add a section to [CHANGELOG.md](CHANGELOG.md) for each development build.
- Phone activation and remote access use one shared relay. It is only deployed with production, so changes in `relay/` cannot be tried in development.
