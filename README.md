# Smart AI Router 3.0

O‘zbekcha AI router: oddiy savollarni GPT-5.4 mini, o‘rta vazifalarni GPT-5.5 orqali bajaradi, murakkab vazifalar uchun esa ko‘rib tahrirlash mumkin bo‘lgan promptni Claude Pro’ga qo‘lda uzatadi.

## Ishga tushirish

1. Node.js 22 va npm o‘rnating.
2. `npm install` ishga tushirib, `.env.example` faylidan `.env.local` yarating.
3. Netlify AI Gateway uchun `OPENAI_API_KEY` va `OPENAI_BASE_URL` qiymatlarini kiriting.
4. `npm run dev` bilan lokal ishga tushiring.

Netlify’ga ulashdan oldin loyiha root katalogini ushbu papka qilib tanlang. Build buyrug‘i `npm run build`; publish katalog talab qilinmaydi. AI Gateway’ni Netlify’da yoqing va uning server tomondagi environment qiymatlarini tekshiring. Kalitlarni hech qachon `NEXT_PUBLIC_` bilan boshlanadigan o‘zgaruvchida saqlamang.

## Routing

- Qoidalar tarjima, salomlashish, oddiy savol, kod, xulosa va murakkab tahlilni avval bepul ajratadi.
- Noaniq savolda GPT-5.4 nano arzon tasniflagich sifatida ishlatiladi; tasniflagich ishlamasa o‘rta darajaga o‘tadi.
- `Avto`: oddiy → GPT-5.4 mini; o‘rta → GPT-5.5; murakkab → Claude Pro uchun xavfsiz handoff.
- `Tejamkor`: faqat OpenAI modellari, murakkab savollar GPT-5.5 ga yuboriladi.
- `Claude Pro`: har qanday savol Claude’ga qo‘lda olib o‘tish uchun tayyorlanadi.

Claude prompti faqat foydalanuvchi tugmani bosganda clipboard’ga ko‘chiriladi va `claude.ai` ochiladi. U avtomatik yuborilmaydi. Claude interfeysida Opus 5.5 mavjud bo‘lsa, foydalanuvchi shu modelni qo‘lda tanlaydi. Javobni ilovaga qayta qo‘shish ixtiyoriy; token soni berilmasa taxmin qilinadi, Claude Pro uchun API xarajati $0 sifatida qayd etiladi.

## Ma’lumotlar va xarajat

Suhbatlar, router rejimi va foydalanish statistikasi brauzer `localStorage`’ida saqlanadi. OpenAI xarajati javobdagi token hisobidan va ilovadagi model narxlaridan taxmin qilinadi; Netlify billing summasidan farq qilishi mumkin. Claude Pro obunasi API xarajati emas.

OpenAI so‘rovlari faqat server route orqali yuboriladi. Route `OPENAI_API_KEY` bilan birga `OPENAI_BASE_URL` ham talab qiladi, shuning uchun Gateway URL sozlanmasa so‘rov to‘xtaydi. Ushbu loyiha deploy qilinmagan; production’da hammaga ochiq qilishdan oldin Netlify darajasida foydalanuvchi/rate-limit himoyasini sozlang.
