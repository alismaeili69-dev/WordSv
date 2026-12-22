// Moments (24-hour word stories with friends) were removed in December 2026.
// What is left: deleting the old social data in Firestore when someone deletes their account.
//
// Collections the old feature wrote (still covered by firestore.rules, so they can be deleted):
//   usernames/{name}, profiles/{uid}, friendships/{a_b}, moments/{id}
import { firebase, currentUser, net } from './sync.js';

export async function deleteSocialData() {
  const u = currentUser();
  if (!u) return;
  const me = u.uid;
  const { F, db } = await firebase();
  const del = (ref) => net(() => F.deleteDoc(ref).catch(() => {}), undefined, { write: true });
  const prof = await net(() => F.getDoc(F.doc(db, 'profiles', me))).catch(() => null);
  const p = prof && prof.exists() ? prof.data() : null;
  const mine = await net(() => F.getDocs(F.query(F.collection(db, 'moments'), F.where('audience', 'array-contains', me))).catch(() => ({ docs: [] })));
  for (const d of mine.docs) if (d.data().author === me) await del(d.ref);
  const fr = await net(() => F.getDocs(F.query(F.collection(db, 'friendships'), F.where('users', 'array-contains', me))).catch(() => ({ docs: [] })));
  for (const d of fr.docs) await del(d.ref);
  if (p && p.username) await del(F.doc(db, 'usernames', p.username));
  await del(F.doc(db, 'profiles', me));
}
