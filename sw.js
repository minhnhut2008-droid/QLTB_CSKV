const C='ktct-v3',A=['./','index.html','app.js','jspdf.js','pos.js','bg-1.jpg','bg-2.jpg','manifest.json','i192.png','i512.png'];
self.oninstall=e=>e.waitUntil(caches.open(C).then(c=>c.addAll(A.map(u=>new Request(u,{cache:'reload'})))).then(()=>skipWaiting()));
self.onfetch=e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
self.onactivate=e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=C).map(x=>caches.delete(x)))));
