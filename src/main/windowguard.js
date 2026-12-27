'use strict';
// Pencerenin ekranı ayrı bir süreçtir. Windows'un belleği bitince o süreç kapanabilir; ana program ve kayıtlar çalışmayı
// sürdürür ama pencere bembeyaz kalır (27.12.2026). Burası ekranı yeniden açar, art arda kapanıyorsa kullanıcıya sorar.
const WAITS = [300, 2000, 6000];      // art arda kapanışlarda yeniden açmadan önceki bekleme (ms); bitince sorulur
const FORGET_MS = 2 * 60 * 1000;      // bu kadar süre ayakta kalan ekranın önceki kapanışları sayılmaz

/**
 * @param {{ reload: (o: { home: boolean }) => void, ask: () => Promise<boolean>, wanted: () => boolean, now?: () => number, later?: Function }} o
 *   reload: ekranı yeniden yükler (home: kapanmaya yol açmış olabilecek sayfa yerine ana sayfa) · ask: "yeniden denensin mi?"
 *   wanted: kullanıcı pencereyi görmek istiyor mu (saatin yanına gizlenmişse soru sorulmaz)
 */
function createWindowGuard({ reload, ask, wanted, now = Date.now, later = setTimeout }) {
  let falls = [];
  let dead = false;
  let busy = false; // yeniden açma sırada veya kullanıcıya soruluyor
  const open = (home) => { busy = false; reload({ home }); };
  async function question() {
    busy = true;
    let again = false;
    try { again = await ask(); } finally { busy = false; }
    if (again) { falls = []; open(true); }
  }
  return {
    get dead() { return dead; },
    /** Ekran süreci kapandı veya sayfa yüklenemedi */
    gone() {
      dead = true;
      if (busy) return;
      falls = falls.filter((t) => now() - t < FORGET_MS);
      const wait = WAITS[falls.length];
      if (wait === undefined) { if (wanted()) question(); return; } // gizliyken wake() bekler
      falls.push(now());
      busy = true;
      later(() => open(falls.length > 1), wait);
    },
    loaded() { dead = false; },
    /** Kullanıcı pencereyi açtı: ekran ölüyse beyaz pencere yerine yeniden yüklenir */
    wake() { if (dead && !busy) { falls = []; open(true); } },
  };
}

module.exports = { createWindowGuard, WAITS };
