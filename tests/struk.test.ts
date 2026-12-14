// Struk: tidak ada baris yang lebih lebar dari kertasnya.
import { describe, it, expect } from 'vitest';
import { receiptLines } from '../src/lib/printer';

const sale = { id: 'a', noStruk: 'A-1', createdAt: 1, kasirNama: 'Tono', status: 'selesai', items: [{ nama: 'Paracetamol', qty: 1, unitNama: 'strip', hargaSatuan: 5000, gross: 5000 }], subtotal: 5000, diskonPromo: 0, diskonMember: 0, diskonManual: 0, total: 5000, metodeBayar: 'tunai', dibayar: 5000, kembali: 0 };
const toko = {
  namaApotek: 'Apotek Barokah Wanarejan Selatan Pemalang', telepon: '+62 856-0000-000',
  alamat: 'Jl. KH. Wahid Hasyim (area Wanarejan Selatan / Bandelan 2), Kec. Taman, Kabupaten Pemalang, Jawa Tengah 52361',
  footerStruk: 'Terima kasih, semoga lekas sembuh\n\nwww.apotek-barokah-wanarejan-selatan-pemalang-jawa-tengah.example',
};

describe('lebar struk', () => {
  for (const [mm, W] of [[58, 32], [80, 48]]) it(`kertas ${mm} mm: semua baris muat ${W} huruf dan isinya utuh`, () => {
    const { lines } = receiptLines(sale, { ...toko, lebarKertas: mm });
    expect(lines.filter((l) => l.t.length > (l.big ? W / 2 : W)).map((l) => l.t)).toEqual([]);
    const isi = lines.map((l) => l.t).join('').replace(/\s/g, '');
    for (const x of [toko.namaApotek, toko.alamat, toko.footerStruk]) expect(isi).toContain(x.replace(/\s/g, ''));
  });
});
