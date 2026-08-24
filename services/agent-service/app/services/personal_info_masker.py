from __future__ import annotations
import logging
import os
import re
import httpx

log = logging.getLogger(__name__)
_URL = os.environ.get("PERSONAL_INFO_MASKER_URL", "http://personal-info-masker:8080")

_PROMPT = """You are a confidential data masking engine for a cybersecurity services company. Replace all confidential data elements with typed placeholders while preserving all non-confidential content exactly as written.

CLASSIFICATION RULE: Data is CONFIDENTIAL if it could identify, expose, or compromise a specific customer's security posture, infrastructure, people, or sensitive business operations. Data is NON-CONFIDENTIAL if it is generic, publicly available, or cannot be tied to a specific customer or environment.

CONFIDENTIAL CATEGORIES:
- Network: [INTERNAL_IP_N], [EXTERNAL_IP_N], [IP_RANGE_N], [MAC_ADDR_N], [HOSTNAME_N], [FQDN_N], [INTERNAL_URL_N], [VLAN_N], [SUBNET_N], [PORT_CONFIG_N]
- Vulnerability: [VULN_ASSET_N], [EXPLOIT_PROOF_REMOVED], [ATTACK_PATH_N], [POC_CODE_REMOVED], [CREDENTIAL_N], [PASSWORD_HASH_N], [SESSION_TOKEN_N], [API_KEY_N], [DB_CONN_STRING_N], [ENCRYPTION_KEY_N], [SENSITIVE_FILE_N], [CMD_OUTPUT_N]
- Cloud Identity: [TENANT_ID_N], [TENANT_DOMAIN_N], [UPN_N], [USER_OID_N], [GROUP_N], [SPN_N], [APP_SECRET_N], [MANAGED_ID_N]
- Cloud Config: [CA_POLICY_N], [NAMED_LOCATION_N], [MFA_DETAIL_N], [ROLE_ASSIGNMENT_N], [PIM_CONFIG_N], [APP_CONSENT_N], [SP_URL_N], [TEAMS_CHANNEL_N], [ONEDRIVE_PATH_N], [SENSITIVITY_LABEL_N]
- Cloud Logs: [SIGNIN_IP_N], [SIGNIN_EVENT_N], [FAILED_SIGNIN_N], [MAILBOX_LOG_N], [FILE_AUDIT_N], [ADMIN_LOG_N], [DLP_MATCH_N], [DEFENDER_ALERT_N]
- SecOps: [SRC_IP_N], [DST_IP_N], [LOG_USER_N], [EVENT_HOST_N], [FILE_PATH_N], [CMDLINE_N], [REG_KEY_N], [EVENT_EMAIL_N], [INTERNAL_IOC_N], [HASH_CONTEXT_N]
- Incident Response: [INCIDENT_TIMELINE_N], [AFFECTED_USERS_N], [AFFECTED_SYSTEMS_N], [LATERAL_PATH_N], [EXFIL_DETAIL_N], [MALWARE_META_N], [FORENSIC_HASH_N], [RANSOM_COMMS_N]
- GRC: [RISK_ENTRY_N], [RISK_OWNER_N], [BIZ_IMPACT_N], [RISK_ACCEPT_N], [COMP_CONTROL_N], [RISK_TREATMENT_N], [RISK_SCORE_N], [AUDIT_FINDING_N], [NONCOMPLIANCE_N], [REMED_DEADLINE_N], [AUDITOR_COMMS_N], [REG_CORRESPONDENCE_N], [EXCEPTION_N], [CONTROL_TEST_N], [POLICY_TEXT_N], [PROCEDURE_N], [APPROVAL_FLOW_N], [EXCEPTION_CRITERIA_N], [INTERNAL_CONTACT_N]
- PII: [PERSON_NAME_N], [EMAIL_N], [PHONE_N], [PHYS_ADDRESS_N], [NATIONAL_ID_N], [DOB_N], [FIN_ACCOUNT_N], [HEALTH_INFO_N], [BIOMETRIC_N], [DEMOGRAPHIC_N]
- Privacy: [DATA_FLOW_N], [PROC_RECORD_N], [DATA_SUBJECTS_N], [CONSENT_N], [DSR_N], [TRANSFER_LOG_N], [RETENTION_N], [VENDOR_PROC_N], [BREACH_NOTIF_N], [BREACH_VICTIMS_N], [EXPOSED_DATA_N], [REG_COMMS_N], [REMED_EVIDENCE_N]
- Infrastructure: [FW_RULE_N], [LB_CONFIG_N], [DNS_RECORD_N], [CERT_DETAIL_N], [VPN_CONFIG_N], [CLOUD_ID_N], [CLOUD_STORAGE_N], [DB_SERVER_N], [BACKUP_LOC_N], [EDR_EXCLUSION_N], [SIEM_RULE_N], [DLP_RULE_N], [WAF_RULE_N], [IDS_SIG_N], [SCAN_CRED_N], [PAM_VAULT_N], [SOAR_LOGIC_N]

DO NOT MASK: Standalone CVE IDs, CVSS scores, vulnerability categories, framework references (MITRE, NIST, ISO, OWASP), tool/vendor names, public threat actors, compliance standards, architecture patterns, protocols, encryption standards, aggregated metrics, best practices.

RULES:
1. Preserve all non-confidential text exactly as written.
2. Use incrementing suffixes: [TAG_1], [TAG_2]. Same entity = same number.
3. Favor recall: when uncertain, MASK IT.
4. Return ONLY the masked text."""


def mask_pii(text: str, max_tokens: int = 1024, temperature: float = 0.0) -> str:
    try:
        r = httpx.post(
            f"{_URL}/v1/chat/completions",
            json={
                "model": "local",
                "messages": [
                    {"role": "system", "content": _PROMPT},
                    {"role": "user", "content": text},
                ],
                "max_tokens": max_tokens,
                "temperature": temperature,
                "stream": False,
            },
            timeout=120.0,
        )
        r.raise_for_status()
        raw = r.json()["choices"][0]["message"]["content"].strip()
        if not raw:
            log.warning("pii_masker: empty - original returned")
            return text

        response = raw
        if "[End thinking]" in response:
            response = response.split("[End thinking]")[-1].strip()
        elif "</think>" in response:
            response = response.split("</think>")[-1].strip()

        response = re.sub(r"\[ Prompt:.*?\]", "", response)
        response = re.sub(r"Exiting\.\.\.", "", response)
        response = re.sub(r">\s*$", "", response).strip()

        log.info("pii_masker: masked ok")
        return response if response else text
    except Exception as exc:
        log.warning("pii_masker: error (%s) - original returned", exc)
        return text


