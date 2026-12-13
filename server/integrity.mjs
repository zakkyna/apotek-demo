// Pemeriksaan kesehatan data. Dijalankan saat server mulai, tiap hari, dan lewat /api/admin/integrity.
// Tujuannya menangkap bug lebih dulu: angka yang seharusnya selalu cocok tapi ternyata tidak.
export function checkIntegrity(store) {
  const problems = [];
  // 1. Setiap jurnal seimbang, dan total semua akun = 0 (neraca seimbang).
  let total = 0;
  for (const j of store.all('journalEntries')) {
    let d = 0, k = 0;
    for (const l of j.lines || []) { d += l.debit || 0; k += l.kredit || 0; }
    if (Math.abs(d - k) > 0.5) problems.push({ kind: 'jurnal-tidak-seimbang', id: j.id, debit: d, kredit: k });
    total += d - k;
  }
  if (Math.abs(total) > 0.5) problems.push({ kind: 'neraca-tidak-seimbang', selisih: total });
  // 2. Sisa stok batch = jumlah mutasinya.
  const moves = new Map();
  for (const m of store.all('stockMoves')) moves.set(m.batchId, (moves.get(m.batchId) || 0) + (m.deltaPcs || 0));
  for (const b of store.all('stockBatches')) {
    const sum = moves.get(b.id) || 0;
    if (sum !== b.qtyPcs) problems.push({ kind: 'stok-tidak-cocok', id: b.id, productId: b.productId, qtyPcs: b.qtyPcs, mutasi: sum });
    if (b.qtyPcs < 0) problems.push({ kind: 'stok-minus', id: b.id, productId: b.productId, qtyPcs: b.qtyPcs });
  }
  // 3. Mutasi yang menunjuk batch tidak ada.
  const batchIds = new Set(store.all('stockBatches').map((b) => b.id));
  for (const [id] of moves) if (!batchIds.has(id)) problems.push({ kind: 'mutasi-tanpa-batch', batchId: id });
  // 4. Penjualan selesai harus punya jurnal.
  const jurnalRef = new Set(store.all('journalEntries').map((j) => j.refId));
  for (const s of store.all('sales')) if (s.status !== 'void' && !jurnalRef.has(s.id)) problems.push({ kind: 'penjualan-tanpa-jurnal', id: s.id, noStruk: s.noStruk });
  return { ok: problems.length === 0, checkedAt: Date.now(), problems: problems.slice(0, 200), count: problems.length };
}
