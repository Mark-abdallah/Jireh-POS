<div align="center">

<img src="electron/logo-color.png" alt="Jireh" width="220">

# Jireh POS

Café point of sale: orders, kitchen, table QR menu, stock, recipes, suppliers, payroll and accounting. Arabic and English.

### [⬇ Download for Windows / تحميل البرنامج](https://github.com/Mark-abdallah/Jireh-POS/releases/latest/download/JirehPOS-Setup.exe)

Windows 10 or 11, 64-bit

</div>

## Install

1. Download and open `JirehPOS-Setup.exe`. It installs by itself and adds a desktop shortcut.
2. The installer is not code-signed yet, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**, only if you downloaded it from this page.
3. The program shows a **machine code**. Send it to whoever gave you the program, and enter the activation code they send back. Each activation code works on one computer only.
4. Choose **This is the café's main PC**, then create the accountant password.

Phones and tablets need no installation or code. They open from the QR codes the program prints.

<div dir="rtl">

## التسطيب

1. حمل ملف `JirehPOS-Setup.exe` وافتحه. هيتسطب لوحده ويحط ايقونة على سطح المكتب.
2. ممكن ويندوز يظهر رسالة «Windows protected your PC» لان الملف لسه من غير توقيع رقمي. دوس **More info** وبعدها **Run anyway**، بس لو محمله من الصفحة دي.
3. البرنامج هيعرض **كود الجهاز**. ابعته للي اداك البرنامج، واكتب كود التفعيل اللي هيبعتهولك. كل كود بيشتغل على جهاز واحد بس.
4. اختار **ده جهاز الكافيه الاساسي**، واعمل باسورد المحاسب.

الموبايل والتابلت مش محتاجين تسطيب ولا كود، بيفتحوا من اكواد QR اللي البرنامج بيطبعها.

</div>

## Run from source

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```
npm install
npm run dev
```

`npm test` runs the tests and `npm run dist` builds the installer in `release/`.
