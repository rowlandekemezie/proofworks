import Proofworks.Flow

/-!
# The seven invariants of SEMANTICS.md, and their preservation

`Inv f` is the conjunction of the seven invariants of SEMANTICS.md plus `Aux f`,
a strengthening (sortedness facts) that makes the induction go through and
justifies that `List.find?` / sorted insertion in `Flow.lean` agree with the
binary search / `sort` of flow.ts. None of the seven is weakened.

Main results (at the end of the file):

* `inv_empty : Inv Flow.empty`
* `inv_preserved : Inv f → apply f m = .ok f' → Inv f'`
* `inv_reachable : Inv (run ms)`
-/

namespace Proofworks

/-! ## Definitions -/

/-- Every item id held by a station, station by station: queue ++ proc ++ out. -/
def locatedIds (f : Flow) : List Nat := f.stations.flatMap Station.located

/-- The ids in `items`, in list order. -/
def itemIds (f : Flow) : List Nat := f.items.map Item.id

/-- 1. Conservation: `created = ‖items‖ + shipped + scrapped`. -/
def Conservation (f : Flow) : Prop :=
  f.created = f.items.length + f.shipped + f.scrapped

/-- 2. Capacity: for every station, `‖queue‖ ≤ cap` and `‖proc‖ ≤ slots`. -/
def Capacity (f : Flow) : Prop :=
  ∀ st ∈ f.stations, st.queue.length ≤ st.cap ∧ st.proc.length ≤ st.slots

/-- 3. Unique location: the item ids found in queues ++ procs ++ outs across all
stations are a permutation of the ids in `items`, and those are duplicate-free. -/
def UniqueLocation (f : Flow) : Prop :=
  (locatedIds f).Perm (itemIds f) ∧ (itemIds f).Nodup

/-- 4. Fresh ids: every id in `items` is `< created`. -/
def FreshIds (f : Flow) : Prop :=
  ∀ it ∈ f.items, it.id < f.created

/-- 5. Ship safety: every `(gate, passed)` in `shipLog` has `gate AND passed = gate`. -/
def ShipSafety (f : Flow) : Prop :=
  ∀ e ∈ f.shipLog, Nat.land e.1 e.2 = e.1

/-- 6. Port discipline: `out = (i, 1)` only at a `check` (3) or `deploy` (4) station. -/
def PortDiscipline (f : Flow) : Prop :=
  ∀ st ∈ f.stations, ∀ i, st.out = some (i, 1) → st.kind = 3 ∨ st.kind = 4

/-- 7. Link integrity: every link's endpoints exist, `from ≠ to`, and the target
is not an intake (0). (Station ids are unique by `Aux`, so "the" target is
well defined; see `Inv.target_not_intake` for the `∀` form.) -/
def LinkIntegrity (f : Flow) : Prop :=
  ∀ l ∈ f.links,
    (∃ a ∈ f.stations, a.id = l.src) ∧
    (∃ b ∈ f.stations, b.id = l.dst ∧ b.kind ≠ 0) ∧
    l.src ≠ l.dst

/-- Strengthening: stations strictly sorted by id (so ids are unique), items
strictly sorted by id, links strictly sorted by `(from, port)` (so `(from, port)`
is unique). -/
def Aux (f : Flow) : Prop :=
  f.stations.Pairwise (fun a b => a.id < b.id) ∧
  f.items.Pairwise (fun a b => a.id < b.id) ∧
  f.links.Pairwise Link.lt

/-- The invariant: the seven invariants of SEMANTICS.md, plus `Aux`. -/
def Inv (f : Flow) : Prop :=
  Conservation f ∧ Capacity f ∧ UniqueLocation f ∧ FreshIds f ∧ ShipSafety f ∧
  PortDiscipline f ∧ LinkIntegrity f ∧ Aux f

/-! ## Generic lemmas -/

section lemmas

theorem nodup_station_ids {ss : List Station} (h : ss.Pairwise (fun a b => a.id < b.id)) :
    (ss.map Station.id).Nodup := by
  unfold List.Nodup
  rw [List.pairwise_map]
  exact h.imp (fun h => Nat.ne_of_lt h)

theorem nodup_item_ids {items : List Item} (h : items.Pairwise (fun a b => a.id < b.id)) :
    (items.map Item.id).Nodup := by
  unfold List.Nodup
  rw [List.pairwise_map]
  exact h.imp (fun h => Nat.ne_of_lt h)

theorem station?_some {f : Flow} {s : Nat} {st : Station} (h : f.station? s = some st) :
    st ∈ f.stations ∧ st.id = s := by
  unfold Flow.station? at h
  refine ⟨List.mem_of_find?_eq_some h, ?_⟩
  simpa using List.find?_some h

theorem station?_none {f : Flow} {s : Nat} (h : f.station? s = none) :
    ∀ x ∈ f.stations, x.id ≠ s := by
  unfold Flow.station? at h
  rw [List.find?_eq_none] at h
  intro x hx hid
  exact h x hx (by simp [hid])

theorem linkAt?_some {f : Flow} {a p : Nat} {l : Link} (h : f.linkAt? a p = some l) :
    l ∈ f.links ∧ l.src = a ∧ l.port = p := by
  unfold Flow.linkAt? at h
  refine ⟨List.mem_of_find?_eq_some h, ?_⟩
  simpa using List.find?_some h

theorem linkAt?_none {f : Flow} {a p : Nat} (h : f.linkAt? a p = none) :
    ∀ x ∈ f.links, ¬(x.src = a ∧ x.port = p) := by
  unfold Flow.linkAt? at h
  rw [List.find?_eq_none] at h
  intro x hx ⟨h1, h2⟩
  exact h x hx (by simp [h1, h2])

/-- Unique ids: two stations of the list with the same id are the same station. -/
theorem eq_of_id_eq {ss : List Station} (hnd : (ss.map Station.id).Nodup) {x y : Station}
    (hx : x ∈ ss) (hy : y ∈ ss) (h : x.id = y.id) : x = y := by
  induction ss with
  | nil => simp at hx
  | cons z zs ih =>
    rw [List.map_cons, List.nodup_cons] at hnd
    rcases List.mem_cons.1 hx with hx' | hx' <;> rcases List.mem_cons.1 hy with hy' | hy'
    · rw [hx', hy']
    · subst hx'
      exact (hnd.1 (by rw [h]; exact List.mem_map_of_mem hy')).elim
    · subst hy'
      exact (hnd.1 (by rw [← h]; exact List.mem_map_of_mem hx')).elim
    · exact ih hnd.2 hx' hy'

/-- The flatMap of a function that is `[]` except at the (unique) station with id `st.id`. -/
theorem flatMap_ite_id {ss : List Station} (hnd : (ss.map Station.id).Nodup) {st : Station}
    (hst : st ∈ ss) (h : Station → List Nat) :
    ss.flatMap (fun x => if x.id = st.id then h x else []) = h st := by
  induction ss with
  | nil => simp at hst
  | cons z zs ih =>
    rw [List.map_cons, List.nodup_cons] at hnd
    rw [List.flatMap_cons]
    rcases List.mem_cons.1 hst with rfl | hmem
    · have : zs.flatMap (fun x => if x.id = st.id then h x else []) = [] := by
        rw [List.flatMap_eq_nil_iff]
        intro x hx
        have : x.id ≠ st.id := fun e => hnd.1 (by rw [← e]; exact List.mem_map_of_mem hx)
        simp [this]
      rw [this, ite_eq_left rfl, List.append_nil]
    · have hne : z.id ≠ st.id := fun e => hnd.1 (by rw [e]; exact List.mem_map_of_mem hmem)
      rw [ite_eq_right hne, ih hnd.2 hmem, List.nil_append]

/-- Pointwise permutation facts add up over a list of stations. -/
theorem flatMap_map_perm {ss : List Station} (g : Station → Station) (a b : Station → List Nat)
    (h : ∀ x ∈ ss, ((g x).located ++ a x).Perm (x.located ++ b x)) :
    ((ss.map g).flatMap Station.located ++ ss.flatMap a).Perm
      (ss.flatMap Station.located ++ ss.flatMap b) := by
  induction ss with
  | nil => simp
  | cons z zs ih =>
    have h1 := (h z (by simp)).count_eq
    have h2 := (ih (fun x hx => h x (by simp [hx]))).count_eq
    rw [List.perm_iff_count]
    intro n
    have e1 := h1 n
    have e2 := h2 n
    simp only [List.map_cons, List.flatMap_cons, List.count_append] at e1 e2 ⊢
    omega

/-- Replacing one station: the located ids change by exactly what that station's change. -/
theorem replace_located {ss : List Station} (hnd : (ss.map Station.id).Nodup) {st st' : Station}
    (hst : st ∈ ss) (hid : st'.id = st.id) {R A : List Nat}
    (h : (st'.located ++ R).Perm (st.located ++ A)) :
    ((replaceStation ss st').flatMap Station.located ++ R).Perm (ss.flatMap Station.located ++ A) := by
  have key := flatMap_map_perm (ss := ss) (fun x => if x.id = st'.id then st' else x)
    (fun x => if x.id = st.id then x.located else [])
    (fun x => if x.id = st.id then st'.located else []) (by
      intro x _
      by_cases hx : x.id = st.id
      · have hx' : x.id = st'.id := hx.trans hid.symm
        rw [ite_eq_left hx', ite_eq_left hx, ite_eq_left hx]
        exact List.perm_append_comm
      · have hx' : x.id ≠ st'.id := by rw [hid]; exact hx
        rw [ite_eq_right hx', ite_eq_right hx, ite_eq_right hx])
  have e1 := flatMap_ite_id hnd hst Station.located
  have e2 := flatMap_ite_id hnd hst (fun _ => st'.located)
  rw [e1, e2] at key
  unfold replaceStation
  rw [List.perm_iff_count] at key h ⊢
  intro n
  have k1 := key n
  have k2 := h n
  simp only [List.count_append] at k1 k2 ⊢
  omega

/-- `move`: one item goes from the source's `out` to the end of the target's queue. -/
theorem move_located {ss : List Station} (hnd : (ss.map Station.id).Nodup) {st t : Station}
    (hst : st ∈ ss) (ht : t ∈ ss) (hne : st.id ≠ t.id) {item port : Nat}
    (hout : st.out = some (item, port)) :
    ((ss.map (moveStation st.id t.id item)).flatMap Station.located).Perm
      (ss.flatMap Station.located) := by
  have key := flatMap_map_perm (ss := ss) (moveStation st.id t.id item)
    (fun x => if x.id = st.id then [item] else []) (fun x => if x.id = t.id then [item] else []) (by
      intro x hx
      unfold moveStation
      by_cases h1 : x.id = st.id
      · have : x = st := eq_of_id_eq hnd hx hst h1
        subst this
        rw [ite_eq_left rfl, ite_eq_left rfl, ite_eq_right hne]
        simp [Station.located, outIds, hout]
      · rw [ite_eq_right h1, ite_eq_right h1]
        by_cases h2 : x.id = t.id
        · rw [ite_eq_left h2, ite_eq_left h2]
          rw [List.perm_iff_count]
          intro n
          simp only [Station.located, List.count_append, List.append_nil]
          omega
        · rw [ite_eq_right h2, ite_eq_right h2])
  have e1 := flatMap_ite_id hnd hst (fun _ => [item])
  have e2 := flatMap_ite_id hnd ht (fun _ => [item])
  rw [e1, e2] at key
  exact (List.perm_append_right_iff _).1 key

/-- `demolish`: dropping the (unique) station with id `st.id` drops exactly its located ids. -/
theorem filter_located {ss : List Station} (hnd : (ss.map Station.id).Nodup) {st : Station}
    (hst : st ∈ ss) :
    ((ss.filter (fun x => x.id != st.id)).flatMap Station.located ++ st.located).Perm
      (ss.flatMap Station.located) := by
  induction ss with
  | nil => simp at hst
  | cons z zs ih =>
    rw [List.map_cons, List.nodup_cons] at hnd
    rcases List.mem_cons.1 hst with rfl | hmem
    · have hz : zs.filter (fun x => x.id != st.id) = zs := by
        rw [List.filter_eq_self]
        intro x hx
        have : x.id ≠ st.id := fun e => hnd.1 (by rw [← e]; exact List.mem_map_of_mem hx)
        simpa using this
      rw [List.filter_cons_of_neg (by simp), hz, List.flatMap_cons]
      exact List.perm_append_comm
    · have hne : z.id ≠ st.id := fun e => hnd.1 (by rw [e]; exact List.mem_map_of_mem hmem)
      rw [List.filter_cons_of_pos (by simpa using hne), List.flatMap_cons, List.flatMap_cons,
        List.append_assoc]
      exact (ih hnd.2 hmem).append_left _

/-- Filtering out a block `G` of a permutation of `L ++ G`. -/
theorem filter_perm_of_perm {I L G : List Nat} (p : Nat → Bool) (h : I.Perm (L ++ G))
    (h1 : ∀ x ∈ L, p x = true) (h2 : ∀ x ∈ G, p x = false) : (I.filter p).Perm L := by
  have := h.filter p
  rw [List.filter_append, List.filter_eq_self.2 h1,
    (List.filter_eq_nil_iff (l := G)).2 (by intro x hx; simp [h2 x hx]), List.append_nil] at this
  exact this

theorem dedup_of_nodup {l : List Nat} (h : l.Nodup) : dedup l = l := by
  induction l with
  | nil => rfl
  | cons x xs ih =>
    rw [List.nodup_cons] at h
    simp [dedup, h.1, ih h.2]

theorem mem_replace {ss : List Station} {st' x : Station} (hx : x ∈ replaceStation ss st') :
    x = st' ∨ x ∈ ss := by
  unfold replaceStation at hx
  obtain ⟨y, hy, rfl⟩ := List.mem_map.1 hx
  split
  · exact Or.inl rfl
  · exact Or.inr hy

theorem forall_replace {P : Station → Prop} {ss : List Station} {st' : Station}
    (h : ∀ x ∈ ss, P x) (h' : P st') : ∀ x ∈ replaceStation ss st', P x := by
  intro x hx
  rcases mem_replace hx with rfl | hx
  · exact h'
  · exact h x hx

/-- The `(id, kind)` of a station: all that link integrity and station order look at. -/
def Station.key (x : Station) : Nat × Nat := (x.id, x.kind)

theorem replace_keys {ss : List Station} (hnd : (ss.map Station.id).Nodup) {st st' : Station}
    (hst : st ∈ ss) (hid : st'.id = st.id) (hk : st'.kind = st.kind) :
    (replaceStation ss st').map Station.key = ss.map Station.key := by
  unfold replaceStation
  rw [List.map_map]
  apply List.map_congr_left
  intro x hx
  simp only [Function.comp_apply]
  split
  · rename_i h
    have : x = st := eq_of_id_eq hnd hx hst (h.trans hid)
    subst this
    simp [Station.key, hid, hk]
  · rfl

theorem moveStation_keys (ss : List Station) (sid tid item : Nat) :
    (ss.map (moveStation sid tid item)).map Station.key = ss.map Station.key := by
  rw [List.map_map]
  apply List.map_congr_left
  intro x _
  simp only [Function.comp_apply, moveStation]
  split
  · rfl
  · split <;> rfl

theorem links_of_keys {ss ss' : List Station} {ls : List Link}
    (hk : ss'.map Station.key = ss.map Station.key)
    (h : ∀ l ∈ ls, (∃ a ∈ ss, a.id = l.src) ∧ (∃ b ∈ ss, b.id = l.dst ∧ b.kind ≠ 0) ∧ l.src ≠ l.dst) :
    ∀ l ∈ ls, (∃ a ∈ ss', a.id = l.src) ∧ (∃ b ∈ ss', b.id = l.dst ∧ b.kind ≠ 0) ∧
      l.src ≠ l.dst := by
  intro l hl
  obtain ⟨⟨a, ha, ha'⟩, ⟨b, hb, hb', hb''⟩, hne⟩ := h l hl
  have ma : a.key ∈ ss'.map Station.key := hk ▸ List.mem_map_of_mem ha
  have mb : b.key ∈ ss'.map Station.key := hk ▸ List.mem_map_of_mem hb
  obtain ⟨a', ha1, ha2⟩ := List.mem_map.1 ma
  obtain ⟨b', hb1, hb2⟩ := List.mem_map.1 mb
  simp only [Station.key, Prod.mk.injEq] at ha2 hb2
  exact ⟨⟨a', ha1, ha2.1 ▸ ha'⟩, ⟨b', hb1, hb2.1 ▸ hb', hb2.2 ▸ hb''⟩, hne⟩

theorem sorted_of_keys {ss ss' : List Station} (hk : ss'.map Station.key = ss.map Station.key)
    (h : ss.Pairwise (fun a b => a.id < b.id)) : ss'.Pairwise (fun a b => a.id < b.id) := by
  have e : ss'.map Station.id = ss.map Station.id := by
    have := congrArg (List.map Prod.fst) hk
    simpa [List.map_map, Function.comp_def, Station.key] using this
  have h' := (List.pairwise_map (f := Station.id) (R := (· < ·))).2 h
  rw [← e] at h'
  exact List.pairwise_map.1 h'

theorem items_sorted_of_ids {items items' : List Item}
    (e : items'.map Item.id = items.map Item.id)
    (h : items.Pairwise (fun a b => a.id < b.id)) : items'.Pairwise (fun a b => a.id < b.id) := by
  have h' := (List.pairwise_map (f := Item.id) (R := (· < ·))).2 h
  rw [← e] at h'
  exact List.pairwise_map.1 h'

theorem forall_items_of_ids {items items' : List Item} (e : items'.map Item.id = items.map Item.id)
    {P : Nat → Prop} (hp : ∀ it ∈ items, P it.id) : ∀ it ∈ items', P it.id := by
  intro it hit
  have : it.id ∈ items.map Item.id := e ▸ List.mem_map_of_mem hit
  obtain ⟨y, hy, hy'⟩ := List.mem_map.1 this
  exact hy' ▸ hp y hy

theorem setPassed_ids (items : List Item) (i v : Nat) :
    (setPassed items i v).map Item.id = items.map Item.id := by
  unfold setPassed
  rw [List.map_map]
  apply List.map_congr_left
  intro x _
  simp only [Function.comp_apply]
  split
  · rename_i h; exact h.symm
  · rfl

theorem filter_item_ids (items : List Item) (p : Nat → Bool) :
    (items.filter (fun it => p it.id)).map Item.id = (items.map Item.id).filter p := by
  rw [List.filter_map]
  rfl

theorem insertStation_perm (s : Station) (ss : List Station) : (insertStation s ss).Perm (s :: ss) := by
  induction ss with
  | nil => simp [insertStation]
  | cons x xs ih =>
    unfold insertStation
    split
    · exact List.Perm.refl _
    · exact (ih.cons x).trans (List.Perm.swap s x xs)

theorem insertStation_sorted {s : Station} {ss : List Station}
    (h : ss.Pairwise (fun a b => a.id < b.id)) (hf : ∀ x ∈ ss, x.id ≠ s.id) :
    (insertStation s ss).Pairwise (fun a b => a.id < b.id) := by
  induction ss with
  | nil => simp [insertStation]
  | cons x xs ih =>
    rw [List.pairwise_cons] at h
    unfold insertStation
    split
    · rename_i hlt
      refine List.pairwise_cons.2 ⟨?_, List.pairwise_cons.2 h⟩
      intro y hy
      rcases List.mem_cons.1 hy with rfl | hy
      · exact hlt
      · exact Nat.lt_trans hlt (h.1 y hy)
    · rename_i hge
      have hne := hf x (by simp)
      refine List.pairwise_cons.2 ⟨?_, ih h.2 (fun y hy => hf y (by simp [hy]))⟩
      intro y hy
      rcases List.mem_cons.1 ((insertStation_perm s xs).mem_iff.1 hy) with rfl | hy
      · omega
      · exact h.1 y hy

theorem insertLink_perm (l : Link) (ls : List Link) : (insertLink l ls).Perm (l :: ls) := by
  induction ls with
  | nil => simp [insertLink]
  | cons x xs ih =>
    unfold insertLink
    split
    · exact List.Perm.refl _
    · exact (ih.cons x).trans (List.Perm.swap l x xs)

theorem insertLink_sorted {l : Link} {ls : List Link} (h : ls.Pairwise Link.lt)
    (hf : ∀ x ∈ ls, ¬(x.src = l.src ∧ x.port = l.port)) : (insertLink l ls).Pairwise Link.lt := by
  induction ls with
  | nil => simp [insertLink]
  | cons x xs ih =>
    rw [List.pairwise_cons] at h
    unfold insertLink
    split
    · rename_i hlt
      refine List.pairwise_cons.2 ⟨?_, List.pairwise_cons.2 h⟩
      intro y hy
      rcases List.mem_cons.1 hy with rfl | hy
      · exact hlt
      · have := h.1 y hy
        unfold Link.lt at *
        omega
    · rename_i hge
      have hne := hf x (by simp)
      refine List.pairwise_cons.2 ⟨?_, ih h.2 (fun y hy => hf y (by simp [hy]))⟩
      intro y hy
      rcases List.mem_cons.1 ((insertLink_perm l xs).mem_iff.1 hy) with rfl | hy
      · unfold Link.lt at *
        omega
      · exact h.1 y hy


theorem perm_erase_append {l : List Nat} {i : Nat} (hi : i ∈ l) : (l.erase i ++ [i]).Perm l :=
  List.perm_append_comm.trans (List.perm_cons_erase hi).symm

theorem finishItems_ids (items : List Item) (i before passed : Nat) :
    (finishItems items i before passed).map Item.id = items.map Item.id := by
  unfold finishItems
  split
  · rfl
  · exact setPassed_ids items i passed

/-- What every "replace one station" step preserves, given facts about the new station. -/
theorem replace_common {f : Flow} (hI : Inv f) {s : Nat} {st st' : Station}
    (hst : f.station? s = some st) (hid : st'.id = st.id) (hk : st'.kind = st.kind)
    (hcap : st'.queue.length ≤ st'.cap ∧ st'.proc.length ≤ st'.slots)
    (hport : ∀ i, st'.out = some (i, 1) → st'.kind = 3 ∨ st'.kind = 4) :
    (∀ x ∈ replaceStation f.stations st', x.queue.length ≤ x.cap ∧ x.proc.length ≤ x.slots) ∧
    (∀ x ∈ replaceStation f.stations st', ∀ i, x.out = some (i, 1) → x.kind = 3 ∨ x.kind = 4) ∧
    (∀ l ∈ f.links, (∃ a ∈ replaceStation f.stations st', a.id = l.src) ∧
      (∃ b ∈ replaceStation f.stations st', b.id = l.dst ∧ b.kind ≠ 0) ∧ l.src ≠ l.dst) ∧
    (replaceStation f.stations st').Pairwise (fun a b => a.id < b.id) := by
  obtain ⟨_, hCap, _, _, _, hPo, hLi, hSs, _, _⟩ := hI
  obtain ⟨hmem, _⟩ := station?_some hst
  have hkeys := replace_keys (nodup_station_ids hSs) hmem hid hk
  exact ⟨forall_replace hCap hcap, forall_replace hPo hport, links_of_keys hkeys hLi,
    sorted_of_keys hkeys hSs⟩

end lemmas

/-! ## Preservation, step by step -/

section steps

variable {f f' : Flow}

theorem inv_build {s k cap slots param : Nat} (hI : Inv f)
    (h : stepBuild f s k cap slots param = .ok f') : Inv f' := by
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepBuild at h
  split at h; · simp at h
  rename_i hnone
  split at h; · simp at h
  split at h; · simp at h
  split at h; · simp at h
  split at h; · simp at h
  simp only [Except.ok.injEq] at h
  subst h
  have hfresh : ∀ x ∈ f.stations, x.id ≠ s := station?_none (by simpa using hnone)
  have hperm := insertStation_perm (Station.mk s k cap slots param [] [] none) f.stations
  refine ⟨hC, ?_, ⟨?_, hNd⟩, hFr, hSh, ?_, ?_, ⟨?_, hIs, hLs⟩⟩
  · intro x hx
    rcases List.mem_cons.1 (hperm.mem_iff.1 hx) with rfl | hx
    · simp
    · exact hCap x hx
  · exact ((hperm.flatMap_right Station.located).trans (by simp [Station.located, outIds, locatedIds])).trans hLoc
  · intro x hx
    rcases List.mem_cons.1 (hperm.mem_iff.1 hx) with rfl | hx
    · simp
    · exact hPo x hx
  · intro l hl
    obtain ⟨⟨a, ha, ha'⟩, ⟨b, hb, hb', hb''⟩, hne⟩ := hLi l hl
    exact ⟨⟨a, hperm.mem_iff.2 (by simp [ha]), ha'⟩, ⟨b, hperm.mem_iff.2 (by simp [hb]), hb', hb''⟩, hne⟩
  · exact insertStation_sorted hSs hfresh

theorem inv_demolish {s : Nat} (hI : Inv f) (h : stepDemolish f s = .ok f') : Inv f' := by
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepDemolish at h
  split at h; · simp at h
  next st hst =>
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, hid⟩ := station?_some hst
  subst hid
  have hnd := nodup_station_ids hSs
  have hfl := filter_located hnd hmem
  have hIG := (hfl.trans hLoc).symm
  have hndLG := hIG.nodup_iff.1 hNd
  rw [List.nodup_append] at hndLG
  obtain ⟨_, hndG, hdisj⟩ := hndLG
  rw [dedup_of_nodup hndG]
  have hItems := filter_perm_of_perm (fun x => !(st.located.contains x)) hIG
    (by
      intro x hx
      have : x ∉ st.located := fun hm => hdisj x hx x hm rfl
      simpa using this)
    (by intro x hx; simpa using hx)
  have hids := filter_item_ids f.items (fun x => !(st.located.contains x))
  refine ⟨?_, ?_, ⟨?_, ?_⟩, ?_, hSh, ?_, ?_, ⟨hSs.filter _, hIs.filter _, hLs.filter _⟩⟩
  · have e1 := hItems.length_eq
    have e2 := hfl.length_eq
    have e3 := hLoc.length_eq
    have e4 := congrArg List.length hids
    simp only [List.length_append, List.length_map, itemIds, locatedIds] at e1 e2 e3 e4
    unfold Conservation at hC ⊢
    simp only
    omega
  · intro x hx
    exact hCap x (List.mem_filter.1 hx).1
  · show List.Perm _ ((f.items.filter _).map Item.id)
    rw [hids]
    exact hItems.symm
  · exact nodup_item_ids (hIs.filter _)
  · intro x hx
    exact hFr x (List.mem_filter.1 hx).1
  · intro x hx
    exact hPo x (List.mem_filter.1 hx).1
  · intro l hl
    obtain ⟨hl, hl'⟩ := List.mem_filter.1 hl
    simp only [Bool.and_eq_true, bne_iff_ne, ne_eq] at hl'
    obtain ⟨⟨a, ha, ha'⟩, ⟨b, hb, hb', hb''⟩, hne⟩ := hLi l hl
    refine ⟨⟨a, List.mem_filter.2 ⟨ha, ?_⟩, ha'⟩, ⟨b, List.mem_filter.2 ⟨hb, ?_⟩, hb', hb''⟩, hne⟩
    · simp only [bne_iff_ne, ne_eq]; rw [ha']; exact hl'.1
    · simp only [bne_iff_ne, ne_eq]; rw [hb']; exact hl'.2

theorem inv_link {a p b : Nat} (hI : Inv f) (h : stepLink f a p b = .ok f') : Inv f' := by
  obtain ⟨hC, hCap, hU, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepLink at h
  split at h
  next sa sb hsa hsb =>
    split at h; · simp at h
    rename_i hab
    split at h; · simp at h
    split at h; · simp at h
    split at h; · simp at h
    split at h; · simp at h
    rename_i hsink
    split at h; · simp at h
    rename_i htaken
    simp only [Except.ok.injEq] at h
    subst h
    have hperm := insertLink_perm { src := a, port := p, dst := b } f.links
    obtain ⟨hma, hida⟩ := station?_some hsa
    obtain ⟨hmb, hidb⟩ := station?_some hsb
    refine ⟨hC, hCap, hU, hFr, hSh, hPo, ?_, ⟨hSs, hIs, ?_⟩⟩
    · intro l hl
      rcases List.mem_cons.1 (hperm.mem_iff.1 hl) with rfl | hl
      · exact ⟨⟨sa, hma, hida⟩, ⟨sb, hmb, hidb, hsink⟩, hab⟩
      · exact hLi l hl
    · exact insertLink_sorted hLs (linkAt?_none (by simpa using htaken))
  · simp at h

theorem inv_unlink {a p : Nat} (hI : Inv f) (h : stepUnlink f a p = .ok f') : Inv f' := by
  obtain ⟨hC, hCap, hU, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepUnlink at h
  split at h; · simp at h
  simp only [Except.ok.injEq] at h
  subst h
  refine ⟨hC, hCap, hU, hFr, hSh, hPo, ?_, ⟨hSs, hIs, hLs.filter _⟩⟩
  intro l hl
  exact hLi l (List.mem_filter.1 hl).1

theorem inv_setcap {s c : Nat} (hI : Inv f) (h : stepSetcap f s c = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepSetcap at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i h2
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with cap := c }) hI' hst rfl rfl
    ⟨by dsimp only; omega, (hCap st hmem).2⟩ (hPo st hmem)
  refine ⟨hC, c1, ⟨?_, hNd⟩, hFr, hSh, c2, c3, ⟨c4, hIs, hLs⟩⟩
  have := replace_located (nodup_station_ids hSs) hmem (st' := { st with cap := c })
    (R := []) (A := []) rfl (by simp [Station.located])
  rw [List.append_nil, List.append_nil] at this
  exact this.trans hLoc

theorem inv_setslots {s n : Nat} (hI : Inv f) (h : stepSetslots f s n = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepSetslots at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i h2
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with slots := n }) hI' hst rfl rfl
    ⟨(hCap st hmem).1, by dsimp only; omega⟩ (hPo st hmem)
  refine ⟨hC, c1, ⟨?_, hNd⟩, hFr, hSh, c2, c3, ⟨c4, hIs, hLs⟩⟩
  have := replace_located (nodup_station_ids hSs) hmem (st' := { st with slots := n })
    (R := []) (A := []) rfl (by simp [Station.located])
  rw [List.append_nil, List.append_nil] at this
  exact this.trans hLoc

theorem inv_setparam {s v : Nat} (hI : Inv f) (h : stepSetparam f s v = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepSetparam at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with param := v }) hI' hst rfl rfl
    (hCap st hmem) (hPo st hmem)
  refine ⟨hC, c1, ⟨?_, hNd⟩, hFr, hSh, c2, c3, ⟨c4, hIs, hLs⟩⟩
  have := replace_located (nodup_station_ids hSs) hmem (st' := { st with param := v })
    (R := []) (A := []) rfl (by simp [Station.located])
  rw [List.append_nil, List.append_nil] at this
  exact this.trans hLoc

theorem inv_create {s : Nat} (hI : Inv f) (h : stepCreate f s = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepCreate at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i hout
  simp only [Except.ok.injEq] at h
  subst h
  have hout : st.out = none := by simpa using hout
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with out := some (f.created, 0) }) hI' hst
    rfl rfl (hCap st hmem) (by intro i hi; simp at hi)
  have hsorted : (f.items ++ [Item.mk f.created 0]).Pairwise (fun a b => a.id < b.id) := by
    rw [List.pairwise_append]
    refine ⟨hIs, by simp, ?_⟩
    intro x hx y hy
    rw [List.mem_singleton] at hy
    subst hy
    exact hFr x hx
  refine ⟨?_, c1, ⟨?_, nodup_item_ids hsorted⟩, ?_, hSh, c2, c3, ⟨c4, hsorted, hLs⟩⟩
  · unfold Conservation at hC ⊢
    simp only [List.length_append, List.length_singleton]
    omega
  · have := replace_located (nodup_station_ids hSs) hmem (st' := { st with out := some (f.created, 0) })
      (R := []) (A := [f.created]) rfl (by simp [Station.located, outIds, hout])
    rw [List.append_nil] at this
    refine this.trans ?_
    show List.Perm _ ((f.items ++ _).map Item.id)
    rw [List.map_append]
    exact hLoc.append_right _
  · intro x hx
    rcases List.mem_append.1 hx with hx | hx
    · exact Nat.lt_succ_of_lt (hFr x hx)
    · rw [List.mem_singleton] at hx
      subst hx
      exact Nat.lt_succ_self _

theorem inv_move {s : Nat} (hI : Inv f) (h : stepMove f s = .ok f') : Inv f' := by
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepMove at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  next item port hout =>
  split at h; · simp at h
  next l hl =>
  split at h; · simp at h
  next t ht =>
  split at h; · simp at h
  rename_i hfull
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, hid⟩ := station?_some hst
  obtain ⟨hlmem, hlsrc, _⟩ := linkAt?_some hl
  obtain ⟨htmem, htid⟩ := station?_some ht
  have hnd := nodup_station_ids hSs
  have hne : st.id ≠ t.id := by
    rw [hid, htid, ← hlsrc]
    exact (hLi l hlmem).2.2
  have hkeys := moveStation_keys f.stations st.id t.id item
  refine ⟨hC, ?_, ⟨(move_located hnd hmem htmem hne hout).trans hLoc, hNd⟩, hFr, hSh, ?_,
    links_of_keys hkeys hLi, ⟨sorted_of_keys hkeys hSs, hIs, hLs⟩⟩
  · intro x hx
    obtain ⟨y, hy, rfl⟩ := List.mem_map.1 hx
    unfold moveStation
    split
    · exact hCap y hy
    · split
      · rename_i hyt
        have : y = t := eq_of_id_eq hnd hy htmem hyt
        subst this
        simp only [List.length_append, List.length_singleton]
        exact ⟨by omega, (hCap y hy).2⟩
      · exact hCap y hy
  · intro x hx
    obtain ⟨y, hy, rfl⟩ := List.mem_map.1 hx
    unfold moveStation
    split
    · intro i hi; simp at hi
    · split
      · exact hPo y hy
      · exact hPo y hy

theorem inv_start {s : Nat} (hI : Inv f) (h : stepStart f s = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepStart at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  next hd tl hq =>
  split at h; · simp at h
  rename_i hbusy
  simp only [Except.ok.injEq] at h
  subst h
  obtain ⟨hmem, _⟩ := station?_some hst
  have hc := hCap st hmem
  rw [hq] at hc
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with queue := tl, proc := st.proc ++ [hd] })
    hI' hst rfl rfl
    ⟨by simp only [List.length_cons] at hc; dsimp only; omega,
     by simp only [List.length_append, List.length_singleton]; omega⟩ (hPo st hmem)
  refine ⟨hC, c1, ⟨?_, hNd⟩, hFr, hSh, c2, c3, ⟨c4, hIs, hLs⟩⟩
  have := replace_located (nodup_station_ids hSs) hmem
    (st' := { st with queue := tl, proc := st.proc ++ [hd] }) (R := []) (A := []) rfl (by
      rw [List.perm_iff_count]
      intro n
      simp only [Station.located, hq, List.count_append, List.count_cons, List.count_nil,
        List.append_nil]
      omega)
  rw [List.append_nil, List.append_nil] at this
  exact this.trans hLoc

theorem inv_finish {s i p : Nat} (hI : Inv f) (h : stepFinish f s i p = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepFinish at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i hi
  split at h; · simp at h
  rename_i hport
  split at h; · simp at h
  rename_i hout
  simp only [Except.ok.injEq] at h
  subst h
  have hi : i ∈ st.proc := by simpa using hi
  have hout : st.out = none := by simpa using hout
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common
    (st' := { st with proc := st.proc.erase i, out := some (i, p) }) hI' hst rfl rfl
    ⟨(hCap st hmem).1, Nat.le_trans (List.erase_sublist.length_le) (hCap st hmem).2⟩
    (by
      intro j hj
      simp only [Option.some.injEq, Prod.mk.injEq] at hj
      dsimp only
      omega)
  have hids := finishItems_ids f.items i (f.passedOf i) (finishPassed st p (f.passedOf i))
  refine ⟨?_, c1, ⟨?_, ?_⟩, forall_items_of_ids (P := fun n => n < f.created) hids hFr, hSh, c2, c3,
    ⟨c4, items_sorted_of_ids hids hIs, hLs⟩⟩
  · have := congrArg List.length hids
    simp only [List.length_map] at this
    unfold Conservation at hC ⊢
    simp only
    omega
  · have := replace_located (nodup_station_ids hSs) hmem
      (st' := { st with proc := st.proc.erase i, out := some (i, p) }) (R := []) (A := []) rfl (by
        rw [List.perm_iff_count]
        intro n
        have e := (perm_erase_append hi).count_eq n
        simp only [Station.located, outIds, hout, List.count_append, List.append_nil] at e ⊢
        omega)
    rw [List.append_nil, List.append_nil] at this
    refine this.trans ?_
    show List.Perm _ ((finishItems _ _ _ _).map Item.id)
    rw [hids]
    exact hLoc
  · show ((finishItems _ _ _ _).map Item.id).Nodup
    rw [hids]
    exact hNd

/-- Shared by `ship` and `scrap`: removing item `i` from proc and from `items`. -/
theorem remove_item {f : Flow} {st : Station} {i : Nat} (hst : st ∈ f.stations)
    (hSs : f.stations.Pairwise (fun a b => a.id < b.id))
    (hLoc : (locatedIds f).Perm (itemIds f)) (hNd : (itemIds f).Nodup) (hi : i ∈ st.proc) :
    ((replaceStation f.stations { st with proc := st.proc.erase i }).flatMap Station.located).Perm
      ((f.items.filter (fun it => it.id != i)).map Item.id) ∧
    ((f.items.filter (fun it => it.id != i)).length + 1 = f.items.length) := by
  have hloc := replace_located (nodup_station_ids hSs) hst
    (st' := { st with proc := st.proc.erase i }) (R := [i]) (A := []) rfl (by
      rw [List.perm_iff_count]
      intro n
      have e := (perm_erase_append hi).count_eq n
      simp only [Station.located, List.count_append, List.append_nil] at e ⊢
      omega)
  rw [List.append_nil] at hloc
  have hIG := (hloc.trans hLoc).symm
  have hndLG := hIG.nodup_iff.1 hNd
  rw [List.nodup_append] at hndLG
  obtain ⟨_, _, hdisj⟩ := hndLG
  have hItems := filter_perm_of_perm (fun x => x != i) hIG
    (by
      intro x hx
      have : x ≠ i := hdisj x hx i (by simp)
      simpa using this)
    (by intro x hx; simp at hx; simp [hx])
  have hids := filter_item_ids f.items (fun x => x != i)
  refine ⟨?_, ?_⟩
  · rw [hids]
    exact hItems.symm
  · have e1 := hItems.length_eq
    have e2 := hloc.length_eq
    have e3 := hLoc.length_eq
    have e4 := congrArg List.length hids
    simp only [List.length_append, List.length_map, List.length_singleton, itemIds, locatedIds]
      at e1 e2 e3 e4
    omega

theorem inv_ship {s i : Nat} (hI : Inv f) (h : stepShip f s i = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepShip at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i hi
  dsimp only at h
  split at h; · simp at h
  rename_i hgate
  simp only [Except.ok.injEq] at h
  subst h
  have hi : i ∈ st.proc := by simpa using hi
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with proc := st.proc.erase i }) hI' hst
    rfl rfl ⟨(hCap st hmem).1, Nat.le_trans (List.erase_sublist.length_le) (hCap st hmem).2⟩
    (hPo st hmem)
  obtain ⟨hloc, hlen⟩ := remove_item hmem hSs hLoc hNd hi
  have hsorted := hIs.filter (fun it => it.id != i)
  refine ⟨?_, c1, ⟨hloc, nodup_item_ids hsorted⟩, ?_, ?_, c2, c3, ⟨c4, hsorted, hLs⟩⟩
  · unfold Conservation at hC ⊢
    simp only
    omega
  · intro x hx
    exact hFr x (List.mem_filter.1 hx).1
  · intro e he
    rcases List.mem_append.1 he with he | he
    · exact hSh e he
    · rw [List.mem_singleton] at he
      subst he
      simpa using hgate

theorem inv_reject {s i : Nat} (hI : Inv f) (h : stepReject f s i = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepReject at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  rename_i hkind
  split at h; · simp at h
  rename_i hi
  split at h; · simp at h
  split at h; · simp at h
  rename_i hout
  simp only [Except.ok.injEq] at h
  subst h
  have hi : i ∈ st.proc := by simpa using hi
  have hout : st.out = none := by simpa using hout
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common
    (st' := { st with proc := st.proc.erase i, out := some (i, 1) }) hI' hst rfl rfl
    ⟨(hCap st hmem).1, Nat.le_trans (List.erase_sublist.length_le) (hCap st hmem).2⟩
    (by intro j _; dsimp only; omega)
  refine ⟨hC, c1, ⟨?_, hNd⟩, hFr, hSh, c2, c3, ⟨c4, hIs, hLs⟩⟩
  have := replace_located (nodup_station_ids hSs) hmem
    (st' := { st with proc := st.proc.erase i, out := some (i, 1) }) (R := []) (A := []) rfl (by
      rw [List.perm_iff_count]
      intro n
      have e := (perm_erase_append hi).count_eq n
      simp only [Station.located, outIds, hout, List.count_append, List.append_nil] at e ⊢
      omega)
  rw [List.append_nil, List.append_nil] at this
  exact this.trans hLoc

theorem inv_scrap {s i : Nat} (hI : Inv f) (h : stepScrap f s i = .ok f') : Inv f' := by
  have hI' := hI
  obtain ⟨hC, hCap, ⟨hLoc, hNd⟩, hFr, hSh, hPo, hLi, hSs, hIs, hLs⟩ := hI
  unfold stepScrap at h
  split at h; · simp at h
  next st hst =>
  split at h; · simp at h
  split at h; · simp at h
  rename_i hi
  simp only [Except.ok.injEq] at h
  subst h
  have hi : i ∈ st.proc := by simpa using hi
  obtain ⟨hmem, _⟩ := station?_some hst
  obtain ⟨c1, c2, c3, c4⟩ := replace_common (st' := { st with proc := st.proc.erase i }) hI' hst
    rfl rfl ⟨(hCap st hmem).1, Nat.le_trans (List.erase_sublist.length_le) (hCap st hmem).2⟩
    (hPo st hmem)
  obtain ⟨hloc, hlen⟩ := remove_item hmem hSs hLoc hNd hi
  have hsorted := hIs.filter (fun it => it.id != i)
  refine ⟨?_, c1, ⟨hloc, nodup_item_ids hsorted⟩, ?_, hSh, c2, c3, ⟨c4, hsorted, hLs⟩⟩
  · unfold Conservation at hC ⊢
    simp only
    omega
  · intro x hx
    exact hFr x (List.mem_filter.1 hx).1

end steps

/-! ## Main theorems -/

theorem inv_empty : Inv Flow.empty := by
  refine ⟨rfl, ?_, ⟨List.Perm.refl _, List.nodup_nil⟩, ?_, ?_, ?_, ?_,
    ⟨List.Pairwise.nil, List.Pairwise.nil, List.Pairwise.nil⟩⟩ <;>
    intro x hx <;> simp [Flow.empty] at hx

/-- Every successful micro-step preserves `Inv`. -/
theorem inv_preserved {f f' : Flow} {m : Micro} : Inv f → apply f m = .ok f' → Inv f' := by
  intro hI h
  unfold apply at h
  split at h
  · simp at h
  · cases m with
    | build s k c n p => exact inv_build hI h
    | demolish s => exact inv_demolish hI h
    | link a p b => exact inv_link hI h
    | unlink a p => exact inv_unlink hI h
    | setcap s c => exact inv_setcap hI h
    | setslots s n => exact inv_setslots hI h
    | setparam s v => exact inv_setparam hI h
    | create s => exact inv_create hI h
    | move s => exact inv_move hI h
    | start s => exact inv_start hI h
    | finish s i p => exact inv_finish hI h
    | ship s i => exact inv_ship hI h
    | reject s i => exact inv_reject hI h
    | scrap s i => exact inv_scrap hI h

/-- A failed step leaves the state unchanged. -/
theorem step_error {f : Flow} {m : Micro} {g : Guard} (h : apply f m = .error g) : step f m = f := by
  unfold step
  rw [h]

theorem step_ok {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : step f m = f' := by
  unfold step
  rw [h]

/-- The oracle's step (skip failed steps) preserves `Inv`. -/
theorem inv_step {f : Flow} (m : Micro) (hI : Inv f) : Inv (step f m) := by
  unfold step
  split
  · rename_i f' h
    exact inv_preserved hI h
  · exact hI

theorem inv_foldl (ms : List Micro) : ∀ f, Inv f → Inv (ms.foldl step f) := by
  induction ms with
  | nil => intro f h; exact h
  | cons m ms ih => intro f h; exact ih _ (inv_step m h)

/-- Every state reachable from `Flow.empty` by folding micro-steps (skipping failed
ones, as the oracle does) satisfies all invariants. -/
theorem inv_reachable (ms : List Micro) : Inv (run ms) :=
  inv_foldl ms Flow.empty inv_empty

/-! ## Extra facts -/

/-- The counters `created`, `shipped`, `scrapped` never decrease, and `shipLog` only grows. -/
theorem apply_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') :
    f.created ≤ f'.created ∧ f.shipped ≤ f'.shipped ∧ f.scrapped ≤ f'.scrapped ∧
    f.shipLog <+: f'.shipLog := by
  unfold apply at h
  split at h
  · simp at h
  · cases m <;>
    simp only [stepBuild, stepDemolish, stepLink, stepUnlink, stepSetcap, stepSetslots,
      stepSetparam, stepCreate, stepMove, stepStart, stepFinish, stepShip, stepReject,
      stepScrap] at h <;>
    (repeat' split at h) <;>
    first
    | (simp at h; done)
    | (simp only [Except.ok.injEq] at h; subst h; simp)

theorem created_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.created ≤ f'.created :=
  (apply_mono h).1

theorem shipped_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.shipped ≤ f'.shipped :=
  (apply_mono h).2.1

theorem scrapped_mono {f f' : Flow} {m : Micro} (h : apply f m = .ok f') : f.scrapped ≤ f'.scrapped :=
  (apply_mono h).2.2.1

theorem step_created_le (f : Flow) (m : Micro) : f.created ≤ (step f m).created := by
  unfold step
  split
  · rename_i f' h; exact created_mono h
  · exact Nat.le_refl _

theorem step_shipped_le (f : Flow) (m : Micro) : f.shipped ≤ (step f m).shipped := by
  unfold step
  split
  · rename_i f' h; exact shipped_mono h
  · exact Nat.le_refl _

/-- Along any run, `created` and `shipped` never decrease. -/
theorem foldl_counters_mono (ms : List Micro) : ∀ f : Flow,
    f.created ≤ (ms.foldl step f).created ∧ f.shipped ≤ (ms.foldl step f).shipped := by
  induction ms with
  | nil => intro f; exact ⟨Nat.le_refl _, Nat.le_refl _⟩
  | cons m ms ih =>
    intro f
    obtain ⟨h1, h2⟩ := ih (step f m)
    exact ⟨Nat.le_trans (step_created_le f m) h1, Nat.le_trans (step_shipped_le f m) h2⟩

/-- With unique station ids, link integrity also holds in `∀` form: whatever
station carries a link's target id is not an intake. -/
theorem Inv.target_not_intake {f : Flow} (hI : Inv f) {l : Link} (hl : l ∈ f.links)
    {b : Station} (hb : b ∈ f.stations) (hid : b.id = l.dst) : b.kind ≠ 0 := by
  obtain ⟨_, _, _, _, _, _, hLi, hSs, _, _⟩ := hI
  obtain ⟨_, ⟨b', hb', hid', hk⟩, _⟩ := hLi l hl
  have : b = b' := eq_of_id_eq (nodup_station_ids hSs) hb hb' (hid.trans hid'.symm)
  exact this ▸ hk

/-- On every state satisfying `Inv`, `move` never reaches its "missing target"
branch (where flow.ts would throw): a link's target station always exists. -/
theorem Inv.link_target_exists {f : Flow} (hI : Inv f) {l : Link} (hl : l ∈ f.links) :
    ∃ t, f.station? l.dst = some t := by
  obtain ⟨_, _, _, _, _, _, hLi, _⟩ := hI
  obtain ⟨_, ⟨b, hb, hid, _⟩, _⟩ := hLi l hl
  cases h : f.station? l.dst with
  | some t => exact ⟨t, rfl⟩
  | none => exact absurd hid (station?_none h b hb)

end Proofworks
