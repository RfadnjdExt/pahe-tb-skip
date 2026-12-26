# Pahe Download Ad Skipper (Chrome & Firefox)

Ekstensi browser (Manifest V3) agar klik tombol download **TB** (dan juga **1F**, **MG**, **GD**) di `pahe.ink` tidak membuka iklan `admediacore.com/r/...` terlebih dahulu, melainkan langsung menuju link tujuan. Sejak v1.3.0 ekstensi ini juga menahan popup iklan saat menekan tombol **CLICK TO VERIFY** di `intercelestial.com` tanpa mengganggu proses verifikasinya, dan sejak v1.5.0 memutus reload loop di halaman perantara `pahe.plus` (v1.6.0 menambah penangkal popup iklan saat klik tombol captcha `Click here to continue` di `pahe.plus`; v1.7.0 memblokir popunder *layer* eksternal `riskaudioblinked.com`/`portalfluently.com` di `intercelestial.com`, termasuk saat klik **GENERATE LINK** / **CONTINUE** di tahap berikutnya; v1.8.0 menambahkan klik otomatis tombol verifikasi di `intercelestial.com` memakai input mouse asli lewat `chrome.debugger`; v1.8.1 menambahkan build Firefox di folder `firefox/` dan memperkuat penangkal `window.open`).

## Kenapa iklannya muncul?

Di halaman `pahe.ink` ada script inline popunder/click-hijack yang mencegat event input pada tombol `.shortc-button` / `.box.download`:

- Script popunder versi baru mendengarkan event `pointerdown` / `touchstart` / `pointerup` / `touchend` / `mousedown` / `mouseup` / `click` di fase *capture*.
- Saat `pointerup` (atau klik) pada tombol download, script membuat anchor tersembunyi berisi `https://admediacore.com/r/<token>` (contoh: `https://admediacore.com/r/gh22ps3lrslz`) lalu memicu klik sintetis ke anchor itu, sehingga tab iklan terbuka dan klik asli dihentikan.
- Versi lama script yang sama mencegat event `click` dan membuka iklan pada klik pertama, baru membuka link asli pada klik kedua.

## Yang dilakukan ekstensi ini

1. `pahe-skip.js` berjalan di **MAIN world** pada `document_start` (sebelum script halaman). Ia lebih dulu memasang listener fase *capture* di `window` untuk `pointerdown`, `touchstart`, `pointerup`, `touchend`, `mousedown`, `mouseup`, dan `click`. Saat event mengenai tombol download:
   - propagasi event dihentikan (`stopImmediatePropagation` + `stopPropagation`) sehingga script popunder halaman tidak pernah menerima gestur tersebut dan tidak bisa membuka iklan;
   - `preventDefault` tidak dipanggil, jadi browser tetap menjalankan perilaku native link (`href` asli, mis. `https://intercelestial.com/?ht=...`, terbuka di tab baru seperti seharusnya).

Catatan penting (v1.2.0): halaman pahe.ink juga menyabotase `Element.prototype.closest` (diganti getter yang mengembalikan fungsi selalu `null`). Karena itu script tidak memakai `closest()`; elemen tombol dicari dengan menelusuri `parentElement` dan `classList` secara manual.
2. `rules.json` (Declarative Net Request):
   - memblokir navigasi `main_frame` ke `admediacore.com` sebagai pengaman tambahan;
   - memblokir semua request (script, XHR, iframe, main_frame/popup, dll.) ke `riskaudioblinked.com` dan `portalfluently.com` (v1.7.0). `riskaudioblinked.com/<path>/<key>.js` adalah library popunder *layer* eksternal dan `portalfluently.com/sfp.js` adalah script pendampingnya yang disisipkan ke halaman `intercelestial.com`.
3. `intercelestial-skip.js` berjalan di **MAIN world** pada `document_start` untuk `intercelestial.com`:
   - Halaman ini punya dua script popunder inline yang menyerang tombol `CLICK TO VERIFY` (`.myButton`):
     - script click-grabber yang membuka iklan lewat `<area>`/`<a>`/`<form>` tersembunyi dan memakai properti `el.__o1` sebagai penanda "sudah pernah dipicu";
     - script pointer-gesture yang membuka redirect `__sd2` (berujung ke `ardance.org/...`) pada `mousedown`/`click` pertama, lalu memanggil `preventDefault()` + `stopImmediatePropagation()` sehingga handler verifikasi situs tidak jalan. Script ini punya cooldown 5 detik di `sessionStorage` dengan key `_q5t`.
   - Ekstensi menandai tombol/tautan (`.myButton`, `button`, `a[href]`) dengan `__o1 = 1` dan menyegarkan timestamp `_q5t` pada setiap event input di fase capture sebelum listener halaman. Hasilnya kedua popunder diam, sementara event klik tetap `isTrusted` dan sampai ke handler verifikasi asli (tombol tetap berfungsi, tidak ada tab iklan yang terbuka).
   - **Popunder layer eksternal (v1.7.0)**: library `riskaudioblinked.com/96/df/fd/<key>.js` memasang `div` overlay transparan layar penuh (inline style `--rdata`, `z-index` sangat tinggi) berisi `<a target="_blank">` ke URL popunder `https://riskaudioblinked.com/fgsp6viu?...&sub3=invoke_layer...`, lalu mendaftarkan listener `mousedown` capture di `document` yang memanggil `window.open(url, "_blank")`. Overlay itulah yang menelan klik **CLICK TO VERIFY** dan membuka tab iklan. Selain diblokir lewat `rules.json`, `intercelestial-skip.js` menyediakan penangkal cadangan: menyembunyikan overlay `div[style*="--rdata"]` lewat CSS + `MutationObserver` (`display:none` + `pointer-events:none`) sehingga klik jatuh ke tombol aslinya, dan membungkus `window.open` agar menolak hanya URL ke host iklan (popunder) sementara `window.open` lain tetap jalan. Pembungkus `window.open` dipasang ulang otomatis pada pemindaian berkala bila halaman menggantinya sendiri setelah `document_start` (v1.8.1). Penangkal ini aktif di semua tahap halaman `intercelestial.com` (verifikasi, `GENERATE LINK`, `CONTINUE`, dst.).
   - Saat halaman menampilkan pesan "Scroll down and click Continue button" dan menyisipkan tombol **Continue** / **Get Link** di bawah, ekstensi otomatis melakukan scroll halus ke tombol tersebut (sekali per tombol).
   - **Klik otomatis (v1.8.0)**: `intercelestial-autoclick.js` (ISOLATED world) mencari tombol `button.myButton` yang terlihat dengan label **CLICK TO VERIFY**, **CONTINUE**, **GENERATE LINK**, atau **GET LINK** setelah halaman selesai dimuat (`document.readyState === "complete"`), memastikan posisi tombol stabil dan tidak tertutup elemen lain (bila perlu mengangkat tombol di atas caption yang menimpanya), lalu meminta service worker `auto-click.js` menempelkan `chrome.debugger` lebih dulu (*arm*). Setelah debugger siap, koordinat tombol diukur ulang dan klik mouse asli dikirim lewat CDP (`Input.dispatchMouseEvent`: `mouseMoved` → `mousePressed` → `mouseReleased`). Event yang dihasilkan tetap `isTrusted=true`, sehingga alur verifikasi situs berjalan seperti diklik manusia. Bila tombol yang sama masih terlihat 3 detik setelah diklik (misalnya klik meleset karena halaman bergeser), tombol itu diklik ulang. Selama menempel, Chrome menampilkan banner **"Pahe Download Ad Skipper started debugging this browser"**; debugger dilepas otomatis setelah 15 detik tanpa klik. Bila Anda menekan **Cancel** pada banner itu, klik otomatis berhenti untuk tab tersebut dan tombol bisa diklik manual. Bila DevTools sedang terbuka pada tab yang sama, `chrome.debugger` tidak bisa menempel dan klik otomatis menyerah setelah dua percobaan (tombol tetap berfungsi manual).
4. `paheplus-reload-fix.js` berjalan di **MAIN world** pada `document_start` untuk `pahe.plus`:
   - **Reload loop**: halaman `pahe.plus/<kode>` punya *frame-buster* di template-nya: bila halaman dimuat di dalam iframe, ia mengganti `window.top.location.href` dengan URL halaman itu sendiri. Script iklan halaman menyisipkan iframe tersembunyi ke `hipodi.com/r/v2?...&d=<URL halaman>`. Saat validator iklan tidak mengirim iklan apa pun, iframe itu diarahkan balik ke URL halaman `pahe.plus` (parameter `d`), sehingga frame-buster langsung me-reload tab utama, lalu script iklan menyisipkan iframe lagi — jadilah reload berulang terus-menerus dan kotak hCaptcha tidak bisa dipakai. Ekstensi mencegat URL iframe tersebut (lewat properti `iframe.src`, `setAttribute`, dan `MutationObserver`) sehingga iframe `hipodi.com` tidak pernah dimuat. Frame-buster tidak terpicu, halaman tenang, dan hCaptcha tetap berfungsi normal.
   - **Popup saat klik "Click here to continue"**: tombol captcha (`#invisibleCaptchaShortlink.btn-captcha`) dibajak oleh dua script popunder:
     - script pointer-gesture (keluarga yang sama dengan `intercelestial.com`) yang membuka iklan lewat `<area>`/`<form>` tersembunyi dan punya cooldown 5 detik di `sessionStorage` key `_q5t`; ekstensi menyegarkan `_q5t` di fase capture sebelum listener halaman sehingga script itu selalu idle dan klik asli tetap sampai ke tombol captcha;
     - click-grabber yang mendengarkan `click` asli pada tombol lalu memicu klik sintetis (`isTrusted=false`) ke `<area>` tersembunyi (fallback ke submit `<form>`). Ekstensi membatalkan klik sintetis itu dengan `preventDefault()` saja — tanpa `stopImmediatePropagation()` — agar handler `onclick` milik penggrab sendiri tetap jalan dan fallback form-nya tidak dipakai, sementara klik asli pengguna dan submit captcha tetap berjalan.
     - Hasilnya: klik "Click here to continue" tidak lagi membuka tab iklan (mis. `auctionr.org`), tombol tetap memproses captcha seperti seharusnya.

> Setelah memperbarui file ekstensi, buka `chrome://extensions` lalu klik tombol **Reload** (ikon panah melingkar) pada kartu ekstensi ini, kemudian reload halaman pahe.ink / intercelestial.com / pahe.plus.

## Cara memasang

1. Buka Chrome dan ketik `chrome://extensions` di address bar.
2. Aktifkan **Developer mode** (pojok kanan atas).
3. Klik **Load unpacked** / **Muat yang tidak dikemas**.
4. Pilih folder: `C:\Users\User\pahe-tb-skip`
5. Reload halaman `https://pahe.ink/x-men-2000-remastered-bluray-480p-720p/`, lalu klik **TB**.

Setelah klik TB, tab link tujuan (`intercelestial.com/...`) langsung terbuka tanpa tab `admediacore.com`.

## Cara memasang di Firefox

Build Firefox ada di folder `firefox/` (manifest terpisah, tanpa izin `debugger`).

1. Buka Firefox (minimal versi 142).
2. Ketik `about:debugging#/runtime/this-firefox` di address bar.
3. Klik **Load Temporary Add-on…** lalu pilih `C:\Users\User\pahe-tb-skip\firefox\manifest.json`.
4. Reload halaman `pahe.ink` / `intercelestial.com` / `pahe.plus`.

Add-on yang dimuat lewat **Load Temporary Add-on…** hanya bertahan sampai Firefox ditutup. Untuk pemasangan permanen di Firefox rilis biasa, add-on perlu ditandatangani lewat [addons.mozilla.org](https://addons.mozilla.org/developers/) (atau gunakan Firefox Developer Edition/Nightly dengan `xpinstall.signatures.required` diset `false`).

Alternatif untuk uji cepat tanpa pasang manual:

```powershell
npx --yes web-ext run --source-dir "C:\Users\User\pahe-tb-skip\firefox" --firefox "C:\Program Files\Mozilla Firefox\firefox.exe"
```

Untuk membuat arsip `.zip` yang bisa dikirim ke AMO: `npx --yes web-ext build --source-dir "C:\Users\User\pahe-tb-skip\firefox" --artifacts-dir web-ext-artifacts`.

### Perbedaan versi Firefox

- Firefox **tidak memiliki API `chrome.debugger`**, jadi tidak ada cara dari ekstensi untuk mengirim klik mouse dengan `isTrusted=true`. Karena situs `intercelestial.com` menolak klik sintetis (`el.click()`), tombol **CLICK TO VERIFY / CONTINUE / GENERATE LINK / GET LINK** di Firefox diklik **manual** oleh Anda; ekstensi tetap memblokir popup/iklan dan menggulir otomatis ke tombol tersebut.
- `firefox/intercelestial-lift.js` (ISOLATED world) mengangkat tombol verifikasi di atas caption yang menutupinya agar klik manual mengenai tombol.
- `intercelestial-autoclick.js` dan `auto-click.js` hanya ada di build Chrome.
- Iklan tetap diblokir lewat `rules.json` (Declarative Net Request) dan penangkal di `intercelestial-skip.js`; alur manual `CLICK TO VERIFY` → `CONTINUE` → `GENERATE LINK` → `CONTINUE` → `GET LINK` sampai `pahe.plus` sudah diuji di Firefox 162 tanpa tab iklan.

### Sinkronisasi file bersama

File yang sama dipakai kedua build (`pahe-skip.js`, `intercelestial-skip.js`, `paheplus-reload-fix.js`, `rules.json`, `icons/`) disalin ke `firefox/`. Setelah mengubah salah satunya di root, jalankan `node sync-firefox.js` agar folder `firefox/` ikut diperbarui (versi manifest Firefox juga disamakan dengan manifest Chrome).

## Catatan

- `pahe-skip.js` aktif di `pahe.ink` (dan subdomainnya); `intercelestial-skip.js` + `intercelestial-autoclick.js` aktif di `intercelestial.com` (dan subdomainnya) pada Chrome, sedangkan di Firefox `intercelestial-skip.js` + `intercelestial-lift.js`; `paheplus-reload-fix.js` aktif di `pahe.plus` (dan subdomainnya).
- Halaman perantara milik situs (intercelestial.com, pahe.plus) masih muncul sesuai alur situs; yang dilewati adalah iklan/popup yang dipicu saat klik tombol download / tombol verifikasi.
- Di `intercelestial.com`, proses verifikasi (tunggu beberapa detik → Continue → tunggu → Get Link) tetap berjalan normal; yang dicegah hanya tab iklan yang tadinya terbuka lebih dulu. Di Chrome sejak v1.8.0 tombol verifikasi juga diklik otomatis; izin `debugger` hanya dipakai untuk mengirim klik mouse ke tab `intercelestial.com` dan debugger langsung dilepas saat tidak dipakai. Di Firefox tombol diklik manual.
- Klik otomatis (khusus Chrome) adalah fitur eksperimental: bila situs mengubah struktur tombol atau memakai pemeriksaan anti-bot yang menolak input terotomatisasi, matikan/abaikan dengan menekan **Cancel** di banner debugger lalu klik tombol secara manual.
