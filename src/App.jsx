
import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
let QrReader = null;
try { QrReader = require('react-qr-reader').default; } catch (e) { QrReader = null; }
const SUPABASE_URL = process.env.REACT_APP_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.REACT_APP_SUPABASE_ANON_KEY || '';
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export default function App() {
  const [stationId, setStationId] = useState('default');
  const [name, setName] = useState('');
  const [hasName, setHasName] = useState(false);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState('inbox');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [sticky, setSticky] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('station') || localStorage.getItem('readack_station') || 'default';
    setStationId(s);
    localStorage.setItem('readack_station', s);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('readack_name');
    if (saved) { setName(saved); setHasName(true); }
  }, []);

  useEffect(() => {
    if (!hasName) return;
    fetchMessages();
    const channel = supabase
      .channel(`public:messages:${stationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `station_id=eq.${stationId}` }, payload => { fetchMessages(); })
      .subscribe();
    return () => { try { supabase.removeChannel(channel); } catch (e) {} };
  }, [hasName, stationId]);

  async function fetchMessages() {
    setLoading(true);
    try {
      const { data, error } = await supabase.from('messages').select('*').eq('station_id', stationId).order('sticky', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw error;
      const visible = (data || []).filter(m => {
        const acks = Array.isArray(m.acks) ? m.acks : (m.acks ? JSON.parse(m.acks) : []);
        return !acks.includes(name);
      });
      setMessages(visible);
    } catch (err) { console.error(err); setError('Kunne ikke hente meldinger'); }
    finally { setLoading(false); }
  }

  function saveName() {
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    localStorage.setItem('readack_name', trimmed);
    setName(trimmed);
    setHasName(true);
    fetchMessages();
  }

  async function createMessage(e) {
    e && e.preventDefault();
    if (!newBody.trim()) return;
    setLoading(true);
    try {
      const payload = { station_id: stationId, title: newTitle || null, body: newBody, author: name || 'Ukjent', sticky: !!sticky };
      const { error } = await supabase.from('messages').insert(payload);
      if (error) throw error;
      setNewBody(''); setNewTitle(''); setSticky(false); setView('inbox'); fetchMessages();
    } catch (err) { console.error(err); setError('Kunne ikke opprette melding'); } finally { setLoading(false); }
  }

  async function ackMessage(id) {
    setMessages(prev => prev.filter(m => m.id !== id));
    try {
      const { data, error } = await supabase.from('messages').select('acks').eq('id', id).single();
      if (error) throw error;
      const current = Array.isArray(data.acks) ? data.acks : (data.acks ? JSON.parse(data.acks) : []);
      if (!current.includes(name)) {
        const newAcks = [...current, name];
        await supabase.from('messages').update({ acks: newAcks }).eq('id', id);
      }
    } catch (err) { console.error('ack error', err); setError('Kunne ikke kvittere meldingen'); fetchMessages(); }
  }

  async function deleteMessage(id) {
    if (!window.confirm('Slette meldingen permanent?')) return;
    try { await supabase.from('messages').delete().eq('id', id); fetchMessages(); } catch (err) { console.error(err); setError('Kunne ikke slette'); }
  }

  function handleScanResult(result) {
    if (!result) return;
    try {
      const text = typeof result === 'object' && result?.text ? result.text : String(result);
      const url = new URL(text, window.location.origin);
      const s = url.searchParams.get('station');
      if (s) { setStationId(s); localStorage.setItem('readack_station', s); setView('inbox'); try { history.replaceState({}, '', window.location.pathname); } catch (e) {} }
      else { if (text.startsWith('station:')) { const s2 = text.split(':')[1]; setStationId(s2); localStorage.setItem('readack_station', s2); setView('inbox'); } }
    } catch (e) { console.error('invalid QR', e); }
  }

  function MessageCard({ m }) {
    return (
      <div style={{background:'#fff', borderRadius:16, padding:16, boxShadow:'0 6px 18px rgba(15,23,42,0.06)'}}>
        <div>
          <div style={{fontSize:12, color:'#64748b'}}>{new Date(m.created_at).toLocaleString()}</div>
          <div style={{marginTop:6, fontWeight:600, fontSize:16}}>{m.title || 'Melding'}</div>
          <div style={{marginTop:8, fontSize:14, whiteSpace:'pre-line'}}>{m.body}</div>
          <div style={{marginTop:8, fontSize:12, color:'#64748b'}}>Forfatter: {m.author || 'ukjent'}</div>
        </div>
        <div style={{marginTop:12, display:'flex', gap:8}}>
          <button onClick={() => ackMessage(m.id)} style={{flex:1, padding:12, borderRadius:12, background:'#059669', color:'#fff', fontWeight:600}}>Jeg har lest</button>
          <button onClick={() => deleteMessage(m.id)} style={{width:48, borderRadius:12}}>Slett</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{minHeight:'100vh', display:'flex', flexDirection:'column'}}>
      <header style={{background:'#fff', padding:16, boxShadow:'0 2px 6px rgba(15,23,42,0.06)'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
          <div>
            <div style={{fontSize:12, color:'#64748b'}}>Stasjon</div>
            <div style={{fontWeight:700, fontSize:16}}>{stationId}</div>
          </div>
          <div style={{textAlign:'right'}}>
            <div style={{fontSize:12, color:'#64748b'}}>Du</div>
            <div style={{fontWeight:600}}>{hasName ? name : 'Ingen'}</div>
          </div>
        </div>
      </header>

      <main style={{padding:16, flex:1, overflow:'auto'}}>
        {!hasName ? (
          <div style={{maxWidth:600, margin:'0 auto'}}>
            <div style={{background:'#fff', padding:20, borderRadius:16}}>
              <h2 style={{margin:0, marginBottom:12}}>Kven er du?</h2>
              <input value={name} onChange={e=>setName(e.target.value)} placeholder="Ditt namn (f.eks. Kari)" style={{width:'100%', padding:12, borderRadius:8, border:'1px solid #e6eef6', fontSize:16}} />
              <button onClick={saveName} style={{width:'100%', marginTop:12, padding:12, borderRadius:12, background:'#2563eb', color:'#fff', fontWeight:700}}>Lagre og fortsett</button>
              <div style={{marginTop:12, fontSize:13, color:'#64748b'}}>Når du har lagra namnet, vil appen vise alle uleste meldingar for denne stasjonen.</div>
            </div>
          </div>
        ) : (
          <>
            {view === 'scanner' && QrReader ? (
              <div style={{background:'#fff', padding:16, borderRadius:16}}>
                <div style={{marginBottom:12}}>Skann stasjonens QR-kode</div>
                <div>
                  <QrReader
                    delay={300}
                    onError={(err) => console.error(err)}
                    onScan={(res) => { if (res) handleScanResult(res); }}
                    style={{ width: '100%' }}
                  />
                </div>
                <div style={{marginTop:12, display:'flex', gap:8}}>
                  <button onClick={() => setView('inbox')} style={{flex:1, padding:12, borderRadius:12, border:'1px solid #e6eef6'}}>Avbryt</button>
                </div>
              </div>
            ) : view === 'new' ? (
              <div style={{maxWidth:600, margin:'0 auto'}}>
                <div style={{background:'#fff', padding:16, borderRadius:16}}>
                  <div style={{fontSize:14, color:'#64748b', marginBottom:8}}>Ny melding for <strong>{stationId}</strong></div>
                  <input value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="Tittel (valgfri)" style={{width:'100%', padding:12, borderRadius:8, border:'1px solid #e6eef6', marginBottom:8}} />
                  <textarea value={newBody} onChange={e=>setNewBody(e.target.value)} placeholder="Skriv melding her" rows={5} style={{width:'100%', padding:12, borderRadius:8, border:'1px solid #e6eef6'}} />
                  <div style={{marginTop:8, display:'flex', alignItems:'center', gap:8}}>
                    <input type="checkbox" checked={sticky} onChange={e=>setSticky(e.target.checked)} />
                    <div style={{fontSize:13}}>Merk som viktig (pin)</div>
                  </div>
                  <div style={{marginTop:12, display:'flex', gap:8}}>
                    <button onClick={createMessage} style={{flex:1, padding:12, borderRadius:12, background:'#2563eb', color:'#fff', fontWeight:700}}>Publiser</button>
                    <button onClick={()=>{ setNewBody(''); setNewTitle(''); setSticky(false); setView('inbox'); }} style={{padding:12, borderRadius:12, border:'1px solid #e6eef6'}}>Avbryt</button>
                  </div>
                </div>
              </div>
            ) : view === 'settings' ? (
              <div style={{maxWidth:600, margin:'0 auto'}}>
                <div style={{background:'#fff', padding:16, borderRadius:16}}>
                  <h3>Innstillinger</h3>
                  <div style={{marginTop:8}}>
                    <label style={{fontSize:13, color:'#64748b'}}>Stasjons-ID</label>
                    <input value={stationId} onChange={e=>{ setStationId(e.target.value); localStorage.setItem('readack_station', e.target.value); }} style={{width:'100%', padding:12, borderRadius:8, border:'1px solid #e6eef6'}} />
                  </div>
                  <div style={{marginTop:12}}>
                    <label style={{fontSize:13, color:'#64748b'}}>Navn</label>
                    <input value={name} onChange={e=>setName(e.target.value)} style={{width:'100%', padding:12, borderRadius:8, border:'1px solid #e6eef6'}} />
                    <div style={{marginTop:8, display:'flex', gap:8}}>
                      <button onClick={saveName} style={{flex:1, padding:12, borderRadius:12, background:'#059669', color:'#fff'}}>Lagre</button>
                      <button onClick={()=>{ localStorage.removeItem('readack_name'); setName(''); setHasName(false); }} style={{padding:12, borderRadius:12, border:'1px solid #e6eef6'}}>Logg av</button>
                    </div>
                  </div>
                  <div style={{marginTop:12, fontSize:13, color:'#64748b'}}>Tips: legg appen til heimeskjermen for enklare tilgang.</div>
                </div>
              </div>
            ) : (
              <div style={{maxWidth:600, margin:'0 auto', display:'grid', gap:12}}>
                {loading ? (
                  <div style={{background:'#fff', padding:16, borderRadius:16}}>Laster...</div>
                ) : messages.length === 0 ? (
                  <div style={{background:'#fff', padding:20, borderRadius:16, textAlign:'center', color:'#64748b'}}>Ingen uleste meldingar</div>
                ) : (
                  <div style={{display:'grid', gap:12}}>
                    {messages.map(m => <MessageCard key={m.id} m={m} />)}
                  </div>
                )}
              </div>
            )}

            {error && <div style={{marginTop:12, textAlign:'center', color:'#b91c1c'}}>{error}</div>}
          </>
        )}
      </main>

      <nav style={{background:'#fff', padding:8, boxShadow:'0 -2px 6px rgba(15,23,42,0.04)'}}>
        <div style={{maxWidth:900, margin:'0 auto', display:'flex', gap:8}}>
          <button onClick={()=>{ setView('inbox'); }} style={{flex:1, padding:12, borderRadius:12, background: view==='inbox' ? '#0f172a' : 'transparent', color: view==='inbox' ? '#fff' : '#0f172a', fontWeight:700}}>Inbox</button>
          <button onClick={()=>{ setView('new'); }} style={{flex:1, padding:12, borderRadius:12, background: view==='new' ? '#0f172a' : 'transparent', color: view==='new' ? '#fff' : '#0f172a', fontWeight:700}}>Ny</button>
          <button onClick={()=>{ setView(QrReader ? 'scanner' : 'settings'); }} style={{flex:1, padding:12, borderRadius:12, background: view==='scanner' ? '#0f172a' : 'transparent', color: view==='scanner' ? '#fff' : '#0f172a', fontWeight:700}}>Skann</button>
          <button onClick={()=>{ setView('settings'); }} style={{flex:1, padding:12, borderRadius:12, background: view==='settings' ? '#0f172a' : 'transparent', color: view==='settings' ? '#fff' : '#0f172a', fontWeight:700}}>Innstillinger</button>
        </div>
      </nav>
    </div>
  );
}
