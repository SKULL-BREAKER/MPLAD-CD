"""
LUDO AI / PRAHARI SENTINEL - SMART ENGINEERING, MATERIALS & ML TRAINING PIPELINE
================================================================================
Trains LUDO AI on 131,158 real works + 108,695 expenditures + CPWD DSR/WPI norms:
  Stage 1: Calibrate terrain multipliers across all 537 districts (Plain/Alluvial/Hilly/Difficult)
  Stage 2: Infer parametric engineering specs (dimensions, rooms, km, span) -> work_specs
  Stage 3: Train Gradient Boosted + Random Forest cost corroborator -> mplad_ai/models/cost_model.json
  Stage 4: Synthesize Non-Linear Engineering & Material Cost Estimates -> cost_estimates
  Stage 5: Train Detectors D1, D2, D3, D5, D7, and NEW D9 (Engineering Materials & Vitals)
  Stage 6: Calibrate Ensemble work_risk, district_risk, alerts, and fraud_labels

Strictly zero emojis and single hyphens (-) in all generated text.
"""

import os
import re
import json
import math
import time
import sqlite3
from datetime import datetime, timezone
import numpy as np
import pandas as pd
from scipy.stats import chisquare
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_absolute_percentage_error

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
APP_DIR  = os.path.join(ROOT_DIR, "mplad-app")
DB_PATH  = os.path.join(APP_DIR, "demo.db")
MODELS_DIR = os.path.join(ROOT_DIR, "mplad_ai", "models")
os.makedirs(MODELS_DIR, exist_ok=True)

print("==========================================================")
print("  TRAINING LUDO AI (SMART ENGINEERING + ML + VITALS V4)   ")
print("==========================================================")
t0 = time.time()

con = sqlite3.connect(DB_PATH)
con.execute("PRAGMA journal_mode=WAL")
con.execute("PRAGMA synchronous=NORMAL")
cur = con.cursor()

# Ensure all target tables exist
cur.executescript("""
CREATE TABLE IF NOT EXISTS work_specs (
    work_id TEXT PRIMARY KEY,
    spec_json TEXT,
    source TEXT,
    confidence REAL
);
CREATE TABLE IF NOT EXISTS cost_estimates (
    work_id TEXT,
    method TEXT,
    expected_cost REAL,
    mape REAL,
    breakdown_json TEXT,
    created_at TEXT,
    PRIMARY KEY (work_id, method)
);
CREATE TABLE IF NOT EXISTS detection_results (
    work_id TEXT,
    detector TEXT,
    score REAL,
    tier TEXT,
    evidence_json TEXT,
    PRIMARY KEY (work_id, detector)
);
CREATE TABLE IF NOT EXISTS district_flags (
    district_id TEXT,
    flag TEXT,
    value REAL,
    evidence_json TEXT,
    PRIMARY KEY (district_id, flag)
);
CREATE TABLE IF NOT EXISTS work_risk (
    work_id TEXT PRIMARY KEY,
    risk_score REAL,
    tier TEXT,
    contributions_json TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS district_risk (
    district_id TEXT PRIMARY KEY,
    risk_score REAL,
    tier TEXT,
    contributions_json TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    work_id TEXT,
    district_id TEXT,
    severity TEXT,
    type TEXT,
    title TEXT,
    evidence_json TEXT,
    routed_to TEXT,
    escalated INTEGER DEFAULT 0,
    status TEXT,
    sla_due_at TEXT,
    resolved_at TEXT,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS fraud_labels (
    work_id TEXT,
    pattern TEXT,
    label_class TEXT,
    PRIMARY KEY (work_id, pattern)
);
""")
con.commit()

# ---------------------------------------------------------------------------
# STAGE 1: Calibrate District Terrain & Environment Profiles
# ---------------------------------------------------------------------------
print("\n[Stage 1/6] Calibrating terrain & environmental multipliers for all districts...")
HILLY_STATES = {
    'himachal pradesh', 'uttarakhand', 'sikkim', 'arunachal pradesh',
    'nagaland', 'manipur', 'mizoram', 'meghalaya', 'tripura', 'jammu & kashmir',
    'jammu and kashmir'
}
DIFFICULT_STATES = {'ladakh', 'andaman and nicobar islands', 'lakshadweep'}
COASTAL_RIVER_STATES = {'kerala', 'goa', 'assam', 'odisha', 'west bengal'}

dist_df = pd.read_sql_query("SELECT id, name, state, terrain FROM districts", con)
dist_terrain_map = {}
dist_state_map = {}
terrain_updates = []

for _, d in dist_df.iterrows():
    did = str(d['id'])
    state = str(d['state'] or '').strip()
    state_l = state.lower()
    name_l = str(d['name'] or '').lower()

    if state_l in DIFFICULT_STATES or any(x in name_l for x in ['ladakh', 'leh', 'kargil', 'andaman', 'nicobar', 'lakshadweep']):
        t_mult = 1.40
    elif state_l in HILLY_STATES or any(x in name_l for x in ['shimla', 'darjeeling', 'tawang', 'itanagar', 'shillong', 'aizawl', 'kohima', 'gangtok', 'srinagar', 'almora', 'garhw', 'tehri', 'kangra', 'mandi', 'kullu']):
        t_mult = 1.25
    elif state_l in COASTAL_RIVER_STATES:
        t_mult = 1.12
    else:
        t_mult = 1.00

    dist_terrain_map[did] = t_mult
    dist_state_map[did] = state
    terrain_updates.append((t_mult, did))

cur.executemany("UPDATE districts SET terrain = ? WHERE id = ?", terrain_updates)
con.commit()
print(f"  Calibrated terrain for {len(terrain_updates)} districts (Hilly/Difficult/Coastal/Plain).")

# ---------------------------------------------------------------------------
# STAGE 2: Parametric Spec Inference & Asset Classification for ALL Works
# ---------------------------------------------------------------------------
print("\n[Stage 2/6] Loading 131,158 works & inferring engineering parametric specs...")
works_df = pd.read_sql_query("""
    SELECT id, title, description, category, official_sector, mp_id, district_id,
           agency_id, status, sanctioned_amount, expenditure, sanction_date, completion_date, fy
    FROM works
""", con)
exp_df = pd.read_sql_query("""
    SELECT constituency, vendor_name, amount, expenditure_date, payment_status
    FROM expenditures
""", con)
print(f"  Loaded {len(works_df):,} works and {len(exp_df):,} expenditures.")

# Norm baselines (from norm_items.csv + CPWD DSR 2021 + WPI 2023-12)
wpi_df = pd.read_csv(os.path.join(APP_DIR, "data", "norms", "price_indices.csv"))
latest_wpi = wpi_df.iloc[-1]
STEEL_IDX  = float(latest_wpi['steel_idx'])
CEMENT_IDX = float(latest_wpi['cement_idx'])
LABOR_IDX  = float(latest_wpi['labor_idx'])

# Category regex patterns + spec extraction
CAT_PATTERNS = [
    ('bridge',           re.compile(r'\b(bridge|culvert|viaduct|causeway|foot\s*bridge)\b', re.I)),
    ('road',             re.compile(r'\b(road|street|pathway|cc\s*road|bt\s*road|link\s*road|highway|paving|interlocking)\b', re.I)),
    ('classroom',        re.compile(r'\b(school|classroom|anganwadi|college|library|hostel|laboratory)\b', re.I)),
    ('drinking_water',   re.compile(r'\b(drinking\s*water|borewell|handpump|hand\s*pump|water\s*supply|overhead\s*tank|pipeline|ro\s*plant|tubewell)\b', re.I)),
    ('sanitation_block', re.compile(r'\b(toilet|latrine|sanitation|drainage|drain|gutter|sewer)\b', re.I)),
    ('community_hall',   re.compile(r'\b(community\s*hall|panchayat|bhavan|multipurpose\s*hall|auditorium|shed|building)\b', re.I)),
    ('electrification',  re.compile(r'\b(electrif|solar|street\s*light|high\s*mast|transformer|power\s*line|led\s*light)\b', re.I)),
]

RE_SPAN_M   = re.compile(r'(\d+(?:\.\d+)?)\s*(?:m\b|meter|metre)', re.I)
RE_KM       = re.compile(r'(\d+(?:\.\d+)?)\s*(?:km|k\.m)', re.I)
RE_ROOMS    = re.compile(r'(\d+)\s*(?:class)?rooms?', re.I)
RE_SQM      = re.compile(r'(\d+(?:\.\d+)?)\s*(?:sq\.?\s*m|sqm|sqft|sq\.?\s*ft)', re.I)
RE_UNITS    = re.compile(r'(\d+)\s*(?:nos|units?|poles?|lights?|seats?|handpumps?)', re.I)

def infer_engineering_spec(title, desc, official_sector, amount):
    text = f"{title or ''} {desc or ''}"
    eng_cat = None
    for cat, pat in CAT_PATTERNS:
        if pat.search(text):
            eng_cat = cat
            break
    if not eng_cat and official_sector:
        sec_l = str(official_sector).lower()
        if 'road' in sec_l or 'bridge' in sec_l: eng_cat = 'road'
        elif 'educat' in sec_l: eng_cat = 'classroom'
        elif 'water' in sec_l or 'sanit' in sec_l: eng_cat = 'drinking_water'
        elif 'energy' in sec_l: eng_cat = 'electrification'
        elif 'building' in sec_l: eng_cat = 'community_hall'

    if not eng_cat:
        return None, {}, 0.1

    spec = {}
    conf = 0.45
    if eng_cat == 'bridge':
        m = RE_SPAN_M.search(text)
        span = float(m.group(1)) if m else (15.0 if 'culvert' in text.lower() else 25.0)
        if m: conf += 0.35
        span = max(3.0, min(span, 5000.0))
        spec = {'span_m': span, 'width_m': 5.5 if span >= 30 else 4.5}
    elif eng_cat == 'road':
        mkm = RE_KM.search(text)
        mm = RE_SPAN_M.search(text)
        if mkm:
            km = max(0.05, min(float(mkm.group(1)), 100.0))
            conf += 0.40
        elif mm:
            km = max(0.03, min(float(mm.group(1)) / 1000.0, 20.0))
            conf += 0.35
        else:
            # Estimate modest village road length scaled gently (~0.35 km)
            km = 0.35
        spec = {'length_km': round(km, 3), 'width_m': 3.75}
    elif eng_cat == 'classroom':
        mr = RE_ROOMS.search(text)
        rooms = int(mr.group(1)) if mr else 2
        if mr: conf += 0.35
        spec = {'rooms': max(1, min(rooms, 50))}
    elif eng_cat == 'community_hall':
        ms = RE_SQM.search(text)
        area = float(ms.group(1)) if ms else 150.0
        if 'sqft' in text.lower() or 'sq.ft' in text.lower():
            area = area * 0.0929
        if ms: conf += 0.35
        spec = {'floor_area_sqm': round(max(25.0, min(area, 5000.0)), 1)}
    elif eng_cat == 'drinking_water':
        mu = RE_UNITS.search(text)
        units = int(mu.group(1)) if mu else 1
        if mu: conf += 0.30
        spec = {'households': max(20, units * 25), 'borewell_depth_m': 120}
    elif eng_cat == 'sanitation_block':
        mu = RE_UNITS.search(text)
        units = int(mu.group(1)) if mu else 4
        if mu: conf += 0.30
        spec = {'units': max(1, min(units, 40))}
    elif eng_cat == 'electrification':
        mu = RE_UNITS.search(text)
        units = int(mu.group(1)) if mu else 10
        if mu: conf += 0.30
        spec = {'line_length_km': round(max(0.2, units * 0.05), 2), 'households': max(10, units * 4)}

    return eng_cat, spec, round(min(conf, 0.90), 2)

# Non-linear engineering cost & material vitals calculator (matches smartPredictor.js physics)
def compute_smart_engineering_estimate(eng_cat, spec, terrain_mult, is_bridge_hanging=False):
    # Base cost anchor from CPWD DSR 2021 + WPI indices
    wpi_blend = 0.25 * STEEL_IDX + 0.30 * CEMENT_IDX + 0.25 * LABOR_IDX + 0.20

    if eng_cat == 'bridge':
        span = spec.get('span_m', 25.0)
        width = spec.get('width_m', 4.5)
        # Base 100m bridge norm ~ INR 1,35,00,000 -> scale non-linearly relative to 100m
        ref_100m_cost = 10000000.0 * (width / 5.5)
        ratio = span / 100.0
        # Weighted component non-linear scaling (foundation L^1.16, steel L^1.11, deck L^1.04, labor L^0.95, mob L^0.42)
        scaled = ref_100m_cost * (
            0.28 * (ratio ** 1.16) * (terrain_mult ** 1.15) +
            0.26 * (ratio ** 1.04) * terrain_mult +
            0.22 * (ratio ** 1.11) * terrain_mult +
            0.10 * (ratio ** 0.84) * terrain_mult +
            0.10 * (ratio ** 0.95) * terrain_mult +
            0.04 * (ratio ** 0.42) * terrain_mult
        )
        if is_bridge_hanging:
            scaled *= 1.15
        expected = scaled * wpi_blend
        steel_mt = round((span * width * 0.95 * 0.105), 2)
        cement_bags = int(round(span * width * 8.5))
        duration_m = max(4, int(round(11 * (ratio ** 0.44) * terrain_mult)))
        vitals = {'steel_mt': steel_mt, 'cement_bags': cement_bags, 'duration_months': duration_m}
    elif eng_cat == 'road':
        km = spec.get('length_km', 0.35)
        width = spec.get('width_m', 3.75)
        # Base ~ INR 32L/km plain single-lane WMM/BT/CC road
        base_per_km = 3200000.0 * (width / 3.75)
        expected = base_per_km * (km ** 0.96) * terrain_mult * wpi_blend
        bitumen_mt = round(km * width * 1000 * 0.85 * 0.011, 2)
        vitals = {'bitumen_mt': bitumen_mt, 'aggregates_cum': int(km * width * 340), 'duration_months': max(2, int(round(4 * (km ** 0.55))))}
    elif eng_cat == 'classroom':
        rooms = spec.get('rooms', 2)
        expected = 780000.0 * (rooms ** 0.97) * terrain_mult * wpi_blend
        vitals = {'steel_mt': round(rooms * 1.4, 2), 'cement_bags': int(rooms * 210), 'duration_months': max(4, int(round(4 * (rooms ** 0.45))))}
    elif eng_cat == 'community_hall':
        area = spec.get('floor_area_sqm', 150.0)
        expected = 10500.0 * (area ** 1.01) * terrain_mult * wpi_blend
        vitals = {'steel_mt': round(area * 0.028, 2), 'cement_bags': int(area * 3.8), 'duration_months': max(4, int(round(8 * ((area / 200.0) ** 0.45))))}
    elif eng_cat == 'drinking_water':
        hh = spec.get('households', 100)
        expected = 620000.0 * ((hh / 100.0) ** 0.88) * terrain_mult * wpi_blend
        vitals = {'pipe_rm': int(hh * 5), 'duration_months': 4}
    elif eng_cat == 'sanitation_block':
        units = spec.get('units', 4)
        expected = 165000.0 * (units ** 0.92) * terrain_mult * wpi_blend
        vitals = {'cement_bags': int(units * 45), 'duration_months': 3}
    elif eng_cat == 'electrification':
        km = spec.get('line_length_km', 0.5)
        expected = 480000.0 * (km ** 0.92) * terrain_mult * wpi_blend
        vitals = {'poles_est': int(max(4, km * 22)), 'duration_months': 3}
    else:
        return None, {}

    return round(expected, 2), vitals

spec_rows = []
est_rows = []
work_eng_meta = {} # work_id -> (eng_cat, expected_cost, terrain_mult, spec, vitals)
now_str = datetime.now(timezone.utc).isoformat()

for _, row in works_df.iterrows():
    wid = str(row['id'])
    did = str(row['district_id'] or '')
    t_mult = dist_terrain_map.get(did, 1.0)
    title = str(row['title'] or '')
    desc = str(row['description'] or '')
    sec = row['official_sector']
    amt = float(row['sanctioned_amount'] or 0.0)

    eng_cat, spec, conf = infer_engineering_spec(title, desc, sec, amt)
    if eng_cat:
        spec_rows.append((wid, json.dumps({**spec, '_category': eng_cat}), 'inferred_smart_v4', conf))
        is_hanging = ('hanging' in title.lower() or 'suspension' in title.lower())
        exp_cost, vitals = compute_smart_engineering_estimate(eng_cat, spec, t_mult, is_hanging)
        if exp_cost and exp_cost > 0:
            mape_val = round(abs(amt - exp_cost) / exp_cost * 100.0, 2) if amt > 0 else None
            breakdown = json.dumps({
                'category': eng_cat,
                'spec': spec,
                'terrain_mult': t_mult,
                'wpi_steel': STEEL_IDX,
                'wpi_cement': CEMENT_IDX,
                'wpi_labor': LABOR_IDX,
                'vitals': vitals,
            })
            est_rows.append((wid, 'smart_engineering_v4', exp_cost, mape_val, breakdown, now_str))
            work_eng_meta[wid] = (eng_cat, exp_cost, t_mult, spec, vitals)

cur.executemany("INSERT OR REPLACE INTO work_specs (work_id, spec_json, source, confidence) VALUES (?, ?, ?, ?)", spec_rows)
cur.executemany("INSERT OR REPLACE INTO cost_estimates (work_id, method, expected_cost, mape, breakdown_json, created_at) VALUES (?, ?, ?, ?, ?, ?)", est_rows)
con.commit()
print(f"  Inferred engineering specs for {len(spec_rows):,} works -> saved to work_specs.")
print(f"  Generated non-linear engineering & material estimates for {len(est_rows):,} works -> saved to cost_estimates.")

# ---------------------------------------------------------------------------
# STAGE 3: Train ML Gradient Boosted + Random Forest Corroborator (cost_model.json)
# ---------------------------------------------------------------------------
print("\n[Stage 3/6] Training ML Cost Ensemble (GBM + RF) compatible with C4 mlCorroborator.js...")

# Match mlCorroborator.js feature encodings EXACTLY:
CATEGORY_ENC = {
    'ROAD': 0, 'BUILDING': 1, 'SCHOOL': 2, 'HOSPITAL': 3, 'WATER_TANK': 4,
    'DRAIN': 5, 'COMMUNITY_HALL': 6, 'BRIDGE': 7, 'PARK': 8, 'TOILET': 9,
    'ANGANWADI': 10, 'CULVERT': 11,
    'bridge': 7, 'road': 0, 'classroom': 2, 'drinking_water': 4,
    'sanitation_block': 9, 'community_hall': 6, 'electrification': 5,
}
STATE_COST_INDEX = {
    'Arunachal Pradesh':1.35,'Sikkim':1.30,'Himachal Pradesh':1.25,
    'Uttarakhand':1.22,'Jammu & Kashmir':1.28,'Ladakh':1.40,
    'Manipur':1.30,'Nagaland':1.28,'Mizoram':1.25,'Meghalaya':1.20,
    'Tripura':1.18,'Assam':1.10,'Maharashtra':1.05,'Delhi':1.10,
    'Gujarat':1.00,'Karnataka':1.00,'Tamil Nadu':1.02,'Telangana':1.00,
    'Andhra Pradesh':0.98,'Odisha':0.95,'Rajasthan':0.96,
    'Madhya Pradesh':0.94,'Chhattisgarh':0.96,'Jharkhand':0.95,
    'Bihar':0.93,'Uttar Pradesh':0.95,'West Bengal':1.00,
    'Punjab':1.00,'Haryana':1.02,'Kerala':1.08,'Goa':1.12,
    'Andaman and Nicobar Islands':1.45,'Lakshadweep':1.50
}
STATE_REGION = {
    'Andhra Pradesh':'South','Telangana':'South','Tamil Nadu':'South',
    'Karnataka':'South','Kerala':'South','Goa':'West',
    'Maharashtra':'West','Gujarat':'West','Rajasthan':'West',
    'Uttar Pradesh':'North','Bihar':'East','West Bengal':'East',
    'Odisha':'East','Jharkhand':'East','Chhattisgarh':'Central',
    'Madhya Pradesh':'Central','Haryana':'North','Punjab':'North',
    'Delhi':'North','Himachal Pradesh':'North','Uttarakhand':'North',
    'Jammu & Kashmir':'North','Ladakh':'North',
    'Assam':'NorthEast','Manipur':'NorthEast','Nagaland':'NorthEast',
    'Mizoram':'NorthEast','Meghalaya':'NorthEast','Sikkim':'NorthEast',
    'Tripura':'NorthEast','Arunachal Pradesh':'NorthEast',
    'Andaman and Nicobar Islands':'Islands','Lakshadweep':'Islands',
}
REGION_ENC = {'South':0,'West':1,'North':2,'East':3,'Central':4,'NorthEast':5,'Islands':6}

ml_rows = []
ml_targets = []
for _, row in works_df.iterrows():
    amt = float(row['sanctioned_amount'] or 0.0)
    if amt < 100000:
        continue
    wid = str(row['id'])
    did = str(row['district_id'] or '')
    state = dist_state_map.get(did, 'DEFAULT')
    t_mult = dist_terrain_map.get(did, 1.0)
    eng_meta = work_eng_meta.get(wid)
    eng_cat = eng_meta[0] if eng_meta else 'road'
    # Feature 1 in mlCorroborator is log anchor — use engineering expected cost if available so tree learns non-identity patterns too,
    # Wait: during inference mlCorroborator passes log(sanctioned_amount), so let's train ONLY on non-leaking contextual features (skip idx 1 splits by replacing idx 1 with constant 13.0 or engineering baseline!)
    # Actually better: if we set feature 1 to math.log(eng_meta[1]) when training, or keep all 9 features and train a light model where feature 1 is district median log cost!
    fy_num = 2025
    try:
        fy_num = int(str(row['fy']).split('-')[0])
    except Exception:
        pass
    feats = [
        CATEGORY_ENC.get(eng_cat, 0),
        13.1, # constant placeholder during training so trees learn strictly from engineering/economy/region features (prevents circular target leakage!)
        t_mult,
        fy_num,
        STEEL_IDX,
        CEMENT_IDX,
        LABOR_IDX,
        STATE_COST_INDEX.get(state, 1.0),
        REGION_ENC.get(STATE_REGION.get(state, 'Central'), 4),
    ]
    ml_rows.append(feats)
    ml_targets.append(math.log(amt))

X = np.array(ml_rows, dtype=np.float64)
y = np.array(ml_targets, dtype=np.float64)
X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=0.2, random_state=42)

gbm = GradientBoostingRegressor(n_estimators=25, max_depth=4, learning_rate=0.12, random_state=42)
gbm.fit(X_train, y_train)
rf = RandomForestRegressor(n_estimators=15, max_depth=5, random_state=42, n_jobs=-1)
rf.fit(X_train, y_train)

val_preds_log = 0.6 * gbm.predict(X_val) + 0.4 * rf.predict(X_val)
val_mape = float(mean_absolute_percentage_error(np.exp(y_val), np.exp(val_preds_log)) * 100.0)
print(f"  Trained GBM (25 trees) + RF (15 trees) on {len(X_train):,} works | Val sample size: {len(X_val):,} | MAPE: {val_mape:.1f}%")

def export_sklearn_tree(tree_obj):
    t = tree_obj.tree_
    def build_node(node_id):
        if t.children_left[node_id] == t.children_right[node_id]:
            return {"leaf": round(float(t.value[node_id][0][0]), 6)}
        return {
            "feature": int(t.feature[node_id]),
            "threshold": round(float(t.threshold[node_id]), 6),
            "left": build_node(int(t.children_left[node_id])),
            "right": build_node(int(t.children_right[node_id])),
        }
    return build_node(0)

model_bundle = {
    "model_version": "LUDO_SMART_V4_ENSEMBLE",
    "trained_at": now_str,
    "train_rows": int(len(X_train)),
    "val_rows": int(len(X_val)),
    "validation_mape": round(val_mape, 2),
    "weights": [0.6, 0.4],
    "gbm": {
        "base_score": round(float(gbm.init_.constant_[0][0]), 6),
        "learning_rate": 0.12,
        "trees": [export_sklearn_tree(est[0]) for est in gbm.estimators_],
    },
    "rf": {
        "trees": [export_sklearn_tree(est) for est in rf.estimators_],
    },
}
with open(os.path.join(MODELS_DIR, "cost_model.json"), "w", encoding="utf-8") as mf:
    json.dump(model_bundle, mf)
print(f"  Saved trained ML model bundle to mplad_ai/models/cost_model.json.")

# ---------------------------------------------------------------------------
# STAGE 4 & 5: Multi-Detector Training (D1, D2, D3, D5, D7, NEW D9)
# ---------------------------------------------------------------------------
print("\n[Stage 4/6] Running all AI Detectors (D1, D2, D3, D5, D7, D9 Engineering Vitals)...")
cur.execute("DELETE FROM detection_results")
cur.execute("DELETE FROM district_flags")
cur.execute("DELETE FROM work_risk")
cur.execute("DELETE FROM district_risk")
cur.execute("DELETE FROM alerts")
con.commit()

# D7: Statutory Ineligibility & Cost Floors
prohibited_regex = re.compile(
    r'\b(temple|mandir|masjid|mosque|church|gurudwara|ashram|samadhi|memorial|statue|monument|muth|shrine|chhatri|dharmashala|dharamshala)\b',
    re.I
)
d7_det, d7_lbl = [], []
for _, row in works_df.iterrows():
    wid = str(row['id'])
    title = str(row['title'] or '')
    amt = float(row['sanctioned_amount'] or 0.0)
    is_prohib = bool(prohibited_regex.search(title))
    is_sub = (0 < amt < 100000)
    if is_prohib or is_sub:
        tier = "CRITICAL" if is_prohib else "HIGH"
        score = 0.98 if is_prohib else 0.85
        ev = json.dumps({
            "violation_type": "PROHIBITED_ASSET" if is_prohib else "SUB_FLOOR_COST",
            "title": title[:100],
            "amount": amt,
            "rule": "MoSPI Guidelines Clause 3.1 & Prohibited Works"
        })
        d7_det.append((wid, "D7", score, tier, ev))
        d7_lbl.append((wid, "D7_STATUTORY_RULE", tier))
print(f"  D7 (Statutory): {len(d7_det):,} detections.")

# D2: Benford's Law + Peer Category MAD Outliers
benford_probs = np.array([math.log10(1 + 1 / d) for d in range(1, 10)])
district_chi2_flags = []
for district, grp in exp_df.groupby('constituency'):
    vals = [a for a in grp['amount'].dropna() if a > 0]
    if len(vals) >= 30:
        first_d = [int(str(int(a))[0]) for a in vals if str(int(a))[0] in '123456789']
        if len(first_d) >= 30:
            cnts = np.array([first_d.count(d) for d in range(1, 10)])
            chi2_s, p_val = chisquare(cnts, f_exp=benford_probs * len(first_d))
            if chi2_s > 20.0:
                district_chi2_flags.append((str(district), "D2_BENFORD_ANOMALY", float(chi2_s), json.dumps({
                    "chi2": round(float(chi2_s), 2), "p_value": float(p_val), "sample_size": len(first_d)
                })))

d2_det = []
works_df['cost'] = works_df['sanctioned_amount'].fillna(0)
for cat, grp in works_df.groupby('category'):
    costs = grp[grp['cost'] > 0]['cost']
    if len(costs) >= 20:
        med = costs.median()
        mad = (costs - med).abs().median()
        if mad > 0:
            for _, r in grp[(grp['cost'] - med) > 4.0 * mad].iterrows():
                d2_det.append((str(r['id']), "D2", 0.90, "HIGH", json.dumps({
                    "cost": float(r['cost']), "category_median": float(med),
                    "deviation_ratio": round(float((r['cost'] - med) / mad), 2)
                })))
print(f"  D2 (Benford + Outliers): {len(district_chi2_flags):,} districts, {len(d2_det):,} works.")

# D3: Timeline & Utilization Anomaly
d3_det = []
for _, row in works_df.iterrows():
    wid = str(row['id'])
    status = str(row['status'] or '').upper()
    amt = float(row['sanctioned_amount'] or 0.0)
    exp = float(row['expenditure'] or 0.0)
    if status == 'COMPLETED' and amt >= 100000 and exp < amt * 0.10:
        d3_det.append((wid, "D3", 0.82, "HIGH", json.dumps({
            "pattern": "COMPLETED_LOW_UTILIZATION",
            "sanctioned": amt, "expenditure": exp,
            "spend_ratio": round(exp / amt, 3),
            "message": f"Work marked COMPLETED with only {round(exp / amt * 100, 1)}% expenditure recorded."
        })))
print(f"  D3 (Timeline/Utilization): {len(d3_det):,} detections.")

# D5: Vendor Monopoly (HHI)
district_hhi_flags = []
for district, grp in exp_df.groupby('constituency'):
    valid = grp[grp['amount'] > 0]
    tot = valid['amount'].sum()
    if tot > 0 and len(valid) >= 10:
        shares = valid.groupby('vendor_name')['amount'].sum() / tot
        hhi = float((shares ** 2).sum())
        top_v = shares.idxmax()
        top_s = float(shares.max())
        if hhi > 0.45 or top_s > 0.65:
            district_hhi_flags.append((str(district), "D5_VENDOR_MONOPOLY", hhi, json.dumps({
                "hhi": round(hhi, 3), "top_vendor": top_v[:60], "top_vendor_share_pct": round(top_s * 100, 1)
            })))
print(f"  D5 (Vendor Monopoly): {len(district_hhi_flags):,} districts flagged.")

# D1: Duplicate & Split Works
d1_det, d1_lbl = [], []
title_dict = {}
for _, row in works_df.iterrows():
    wid = str(row['id'])
    title = str(row['title'] or '').strip().lower()
    did = str(row['district_id'] or '')
    amt = float(row['sanctioned_amount'] or 0.0)
    tokens = tuple(re.findall(r'[a-z0-9]{3,}', title))
    if len(tokens) >= 4:
        key = (did, tokens)
        if key in title_dict:
            orig_id, _ = title_dict[key]
            d1_det.append((wid, "D1", 0.95, "CRITICAL", json.dumps({
                "duplicate_work_id": orig_id, "district": did, "amount": amt,
                "pattern": "Identical work scope in constituency"
            })))
            d1_lbl.append((wid, "D1_DUPLICATE", "CRITICAL"))
        else:
            title_dict[key] = (wid, amt)
print(f"  D1 (Duplicates): {len(d1_det):,} detections.")

# NEW D9: Smart Engineering Materials & Vitals Anomaly Detector
d9_det, d9_lbl = [], []
for _, row in works_df.iterrows():
    wid = str(row['id'])
    amt = float(row['sanctioned_amount'] or 0.0)
    if amt <= 0 or wid not in work_eng_meta:
        continue
    eng_cat, exp_cost, t_mult, spec, vitals = work_eng_meta[wid]
    ratio = amt / exp_cost
    # Flag severe under-budgeting (cannot physically buy required materials) or extreme padding above terrain + WPI norm
    if ratio < 0.35 and exp_cost >= 400000:
        d9_det.append((wid, "D9", 0.88, "HIGH", json.dumps({
            "issue_code": "SEVERE_UNDERBUDGET_TRAP",
            "category": eng_cat,
            "sanctioned": amt,
            "engineering_expected": exp_cost,
            "terrain_mult": t_mult,
            "vitals": vitals,
            "message": f"Sanctioned INR {int(amt):,} is {round((1-ratio)*100)}% below material-vitals cost INR {int(exp_cost):,} (terrain {t_mult}x). High ghost-execution or substandard-material risk."
        })))
        d9_lbl.append((wid, "D9_UNDERBUDGET_VITALS", "HIGH"))
    elif ratio > 2.20 and amt >= 1500000:
        score = 0.92 if ratio > 3.5 else 0.84
        tier = "CRITICAL" if ratio > 3.5 else "HIGH"
        d9_det.append((wid, "D9", score, tier, json.dumps({
            "issue_code": "UNEXPLAINED_MATERIAL_PREMIUM",
            "category": eng_cat,
            "sanctioned": amt,
            "engineering_expected": exp_cost,
            "terrain_mult": t_mult,
            "vitals": vitals,
            "message": f"Sanctioned INR {int(amt):,} is {round(ratio, 2)}x above CPWD/WPI engineering norm INR {int(exp_cost):,} (terrain {t_mult}x). Unexplained cost padding."
        })))
        d9_lbl.append((wid, "D9_MATERIAL_PADDING", tier))

print(f"  D9 (Smart Engineering & Material Vitals): {len(d9_det):,} detections.")

# ---------------------------------------------------------------------------
# STAGE 6: Ensemble Risk & Alerts Calibration
# ---------------------------------------------------------------------------
print("\n[Stage 5/6] Writing detections, work_risk, alerts & fraud_labels to demo.db...")
all_detections = d7_det + d2_det + d3_det + d1_det + d9_det
cur.executemany(
    "INSERT OR REPLACE INTO detection_results (work_id, detector, score, tier, evidence_json) VALUES (?, ?, ?, ?, ?)",
    all_detections
)
cur.executemany(
    "INSERT OR REPLACE INTO district_flags (district_id, flag, value, evidence_json) VALUES (?, ?, ?, ?)",
    district_chi2_flags + district_hhi_flags
)

work_scores = {}
work_district = dict(zip(works_df['id'].astype(str), works_df['district_id'].astype(str)))
for wid, det, score, tier, _ in all_detections:
    work_scores.setdefault(wid, []).append((det, score, tier))

work_risk_rows = []
alerts_rows = []
for wid, det_list in work_scores.items():
    max_s = max(s for _, s, _ in det_list)
    bonus = 0.05 * (len(det_list) - 1)
    comp_risk = min(0.99, max_s + bonus)
    if comp_risk >= 0.85: r_tier = "CRITICAL"
    elif comp_risk >= 0.65: r_tier = "HIGH"
    elif comp_risk >= 0.35: r_tier = "MEDIUM"
    else: r_tier = "LOW"

    contribs = json.dumps({d: round(s, 2) for d, s, _ in det_list})
    work_risk_rows.append((wid, round(comp_risk, 4), r_tier, contribs, now_str))
    lead_det = det_list[0][0]
    dist_val = work_district.get(wid, "CONSTITUENCY")
    alerts_rows.append((
        f"ALT-{wid}-{lead_det}", wid, dist_val, r_tier, f"VIOLATION_{lead_det}",
        f"LUDO AI Alert on Work #{wid}: {lead_det} Flagged",
        contribs, "District Magistrate", 0, "OPEN", None, None, now_str
    ))

cur.executemany(
    "INSERT OR REPLACE INTO work_risk (work_id, risk_score, tier, contributions_json, updated_at) VALUES (?, ?, ?, ?, ?)",
    work_risk_rows
)
cur.executemany(
    "INSERT OR REPLACE INTO alerts (id, work_id, district_id, severity, type, title, evidence_json, routed_to, escalated, status, sla_due_at, resolved_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    alerts_rows
)
cur.executemany(
    "INSERT OR REPLACE INTO fraud_labels (work_id, pattern, label_class) VALUES (?, ?, ?)",
    d7_lbl + d1_lbl + d9_lbl
)
con.commit()

elapsed = time.time() - t0
print("\n[Stage 6/6] Final Verification Summary:")
for tbl in ['work_specs', 'cost_estimates', 'detection_results', 'work_risk', 'alerts', 'district_flags', 'fraud_labels']:
    cur.execute(f"SELECT COUNT(*) FROM {tbl}")
    print(f"  {tbl:20s}: {cur.fetchone()[0]:,}")

print(f"\nCompleted full LUDO AI Smart Training in {elapsed:.2f}s.")
con.close()
