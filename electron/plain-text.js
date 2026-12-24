// الكلام اللي بيتعرض ويتطبع بيتكتب بألف من غير همزة ومن غير تشكيل. الداتا المتسجلة بتفضل زي ما هي
const simple = (text) => text.replace(/[أإآ]/g, 'ا').replace(/[\u064B-\u0652]/g, '');
module.exports = { simple };
