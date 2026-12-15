import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp, actorOf, Modal } from '../ui';
import { tgl } from '../lib/fmt';
import { kodeBelumSelesai, selesaikanCatatan } from '../lib/catatan';
import { useCatalog } from './Pos';
import { KodeBaru } from './BarangForm';

/** Kode yang dikabarkan kasir dan belum diurus. Kosong bagi akun yang tidak boleh mengubah data barang. */
export function useKodeBaru() {
  const { can } = useApp();
  const ada = can('product.manage');
  const list = useLiveQuery(() => kodeBelumSelesai(), []) || [];
  return ada ? list : [];
}

/** Daftar kode: tiap kode bisa didaftarkan (selesai sendiri setelah terdaftar) atau langsung ditandai selesai. */
export function DaftarKodeBaru({ onClose }: { onClose: () => void }) {
  const { user, toast } = useApp();
  const list = useKodeBaru();
  const cat = useCatalog();
  const [daftar, setDaftar] = useState('');
  const selesai = async (id: string) => { try { await selesaikanCatatan(id, actorOf(user)); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <Modal title="Barang belum terdaftar" onClose={onClose}>
      {list.length > 0
        ? <ul className="ed-l kat-l">{list.map((n) => (
          <li key={n.id}><span><b>{n.kode}</b><small>dari {n.dariNama}, {tgl(n.createdAt)}</small></span>
            <span className="row"><button className="link" onClick={() => setDaftar(n.kode)}>Daftarkan</button><button className="link" onClick={() => selesai(n.id)}>Selesai</button></span></li>))}</ul>
        : <p className="muted">Tidak ada.</p>}
      {daftar && <KodeBaru code={daftar} cat={cat} onClose={() => setDaftar('')} onDone={() => { setDaftar(''); toast('Barang terdaftar'); }} />}
    </Modal>
  );
}

/** Kode yang dikabarkan kasir, untuk yang boleh mengubah data barang (beranda karyawan, Barang & stok). Tidak tampil bila kosong. */
export function KodeBaruPanel() {
  const list = useKodeBaru();
  const [buka, setBuka] = useState(false);
  if (!list.length) return null;
  return <section className="panel">
    <ul className="agenda tindak"><li className="soon"><span className="when"><b>{list.length}</b></span><span className="grow"><b>Barang belum terdaftar</b><div className="muted small">{list.length} kode dari kasir</div></span>
      <button className="ghost" aria-label="Lihat: Barang belum terdaftar" onClick={() => setBuka(true)}>Lihat</button></li></ul>
    {buka && <DaftarKodeBaru onClose={() => setBuka(false)} />}
  </section>;
}
