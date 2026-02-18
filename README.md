# Drata CIS Requirement Scoring Demo

A lightweight Next.js application that generates **requirement-level compliance scores** for a selected framework (e.g., CIS8) using the Drata Public API.

This tool evaluates controls under each requirement and produces:

- Requirement-level score (0–100)
- Control-level scoring
- Monitoring test coverage
- Policy linkage validation
- Readiness counts
- CSV exports for both requirements and controls

---

# 🎯 Purpose

This project demonstrates a **requirement-first scoring model** where:

- Each requirement score = average of its controls
- Each control score = weighted composite of:
  - Policy Defined
  - Implementation Status
  - Control Automated
  - Control Reported (monitor-based)

Weights are configurable and normalized to 100.

---

# 🧠 Scoring Model

## Control-Level Components

Each control may contribute up to 4 components:

| Component              | Source            | Notes |
|------------------------|------------------|-------|
| Policy Defined         | Custom Field     | Requires ACTIVE policy link |
| Implementation Status  | Custom Field     | Scored by dropdown value |
| Control Automated      | Custom Field     | Optional picker |
| Control Reported       | Monitoring Tests | PASS or READY |

If a component is marked **Not Applicable**, it is excluded from scoring (weight removed).

Control score is normalized to 0–100.

---

## Requirement-Level Score

```
Requirement Score = Average of all Control Scores
```

Each control contributes equally to the requirement.

---

# 📊 Monitoring Logic

Monitoring tests are fetched from:

```
GET /public/v2/workspaces/{workspaceId}/monitoring-tests
```

We treat:

- `PASS`
- `READY`

as **pass-like** for reporting purposes.

We track:

- Associated monitor count
- PASS/READY monitor count
- Strict PASS count
- Controls with ≥1 passing monitor

---

# 📘 Policy Logic

Policies are validated through:

```
GET /public/v2/policies?statuses[]=ACTIVE
```

If the list response does not include controls, we fall back to:

```
GET /public/v2/policies/{id}?expand[]=controls
```

A control only scores 100% for Policy Defined if:

- It is not marked "Not Applicable"
- It is linked to an ACTIVE policy

---

# 🏗 Required Custom Fields

The following control-level custom fields must exist:

### 1️⃣ Policy Defined

Dropdown values such as:

- No Policy  
- Informal Policy  
- Written Policy  
- Approved Written Policy  
- Not Applicable  

---

### 2️⃣ Implementation Status

Examples:

- Not Implemented  
- Implemented on Some Systems  
- Implemented on Most Systems  
- Implemented on All Systems  
- Not Applicable  

---

### 3️⃣ Control Automated (Optional)

Examples:

- Not Automated  
- Automated on Some Systems  
- Automated on Most Systems  
- Automated on All Systems  
- Not Applicable  

---

# 🚀 Setup

## 1. Install dependencies

```bash
npm install
```

## 2. Run development server

```bash
npm run dev
```

Open:

```
http://localhost:3000
```

---

# 🔐 Authentication

You must provide:

- Base URL: `https://public-api.drata.com`
- API Key (Bearer token)

The app stores credentials in an HTTP-only session cookie via `/api/session`.

---

# 📤 CSV Exports

## Requirements CSV

Includes:

- Requirement ID  
- Requirement Name  
- Requirement Score  
- Control Count  
- Ready / Not Ready counts  
- Associated Monitor Count  
- PASS Monitor Count  
- Active Policy Control Count  

---

## Controls CSV

Includes:

- Control ID  
- Control Code  
- Control Score  
- Readiness  
- Active Policy Flag  
- Monitor Counts  

---

# ⚖ Weight Configuration

Weights must sum to 100.

Example:

| Component     | Weight |
|---------------|--------|
| Policy        | 25     |
| Implemented   | 35     |
| Automated     | 20     |
| Reported      | 20     |

If weights do not equal 100, report execution is blocked.

---

# 🧩 Known Nuances

- READY monitor status is treated as passing for reporting.
- Strict PASS count is also tracked separately.
- If custom field names do not match exactly, scoring will not reflect dropdown changes.
- Policy Defined scoring is based on ACTIVE policy linkage, not dropdown text alone.
- Controls marked Not Applicable are excluded from scoring weight calculation.

---

# 📌 Disclaimer

This is a demonstration scoring engine and not an official Drata product.

Use at your own discretion for internal evaluation or advisory purposes.