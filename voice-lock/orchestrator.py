"""ULTRON Phase 1 Multi-Agent Orchestrator & Guardian safety layer (Python).

Mirrors src/services/orchestrator.ts for the Windows 11 PyQt6 Desktop Orb:
  - Classifies commands into OPERATOR, CREATOR, RESEARCHER, or GENERAL
  - Enforces Guardian voice confirmation before destructive/external actions
  - Optional Groq fast-router / LLM helper when GROQ_API_KEY is configured
    (never hardcodes secrets; gracefully unused if key is absent)
"""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger("ultron-orchestrator")

ROLE_OPERATOR = "OPERATOR"
ROLE_CREATOR = "CREATOR"
ROLE_RESEARCHER = "RESEARCHER"
ROLE_GENERAL = "GENERAL"

VALID_ROLES = (ROLE_OPERATOR, ROLE_CREATOR, ROLE_RESEARCHER, ROLE_GENERAL)

ROLE_DIRECTIVES: dict[str, str] = {
    ROLE_OPERATOR: (
        "Active agent role: OPERATOR — execute browser/site opens, Gmail/inbox checks, "
        "Calendar, YouTube stats, timers, and Notes crisply."
    ),
    ROLE_CREATOR: (
        "Active agent role: CREATOR — YouTube & content strategist for ideas, scripts, "
        "titles, descriptions, tags, and thumbnail prompts."
    ),
    ROLE_RESEARCHER: (
        "Active agent role: RESEARCHER — technical & debugging specialist explaining "
        "concepts and fixing code clearly in Hinglish/English."
    ),
    ROLE_GENERAL: (
        "Active agent role: GENERAL — quick, sharp conversational assistant."
    ),
}

_OPERATOR_RE = re.compile(
    r"\b(?:open|kholo|khol\s*do|launch|visit|go\s+to|goto|chalao|timer|pomodoro|countdown|"
    r"alarm|gmail|email|emails|mail|inbox|unread|calendar|events?|schedule|meeting|"
    r"note\s+likho|notes?|todo|reminder|bookmark|browser|chrome|edge|firefox|brave|"
    r"youtube\s+pe|google\s+pe|amazon\s+pe|flipkart\s+pe|search\s+karo|dhundho|stats|subscribers?)\b"
    r"|खोलो|खोल|चलाओ|ईमेल|मेल|कैलेंडर|टाइमर|नोट",
    re.IGNORECASE | re.UNICODE,
)

_CREATOR_RE = re.compile(
    r"\b(?:script|hook|thumbnail|thumb\s*nail|video\s+ideas?|youtube\s+(?:idea|title|script|"
    r"description|tag|seo|channel\s+plan)|titles?|descriptions?|tags?|captions?|hashtags?|"
    r"shorts?\s+idea|reel\s+idea|reels?\s+script|content\s+idea|content\s+plan|blog\s+post|"
    r"storyboard|outline|intro\s+likho|outro)\b"
    r"|स्क्रिप्ट|थंबनेल|टाइटल|टैग|डिस्क्रिप्शन|आइडिया",
    re.IGNORECASE | re.UNICODE,
)

_RESEARCHER_RE = re.compile(
    r"\b(?:debug|error|exception|traceback|stack\s*trace|bug|fix\s+(?:this|the|my)?\s*code|"
    r"compile|syntax|algorithm|complexity|big\s*o|architecture|explain|how\s+(?:does|do|to|can)|"
    r"why\s+(?:does|is|did|are)|difference\s+between|compare|vs\b|react|typescript|javascript|"
    r"python|rust|golang|java|c\+\+|sql|database|supabase|api|rest|graphql|docker|git|vercel|"
    r"llm|transformer|neural|quantum|physics|math|kaise\s+(?:kaam|hota|kare|banta)|"
    r"kya\s+hota\s+hai|samjhao|code\s+(?:batao|likho|explain))\b"
    r"|समझाओ|कैसे\s+काम|कोड|बग|एरर",
    re.IGNORECASE | re.UNICODE,
)

_GUARDIAN_RULES: list[tuple[re.Pattern, str]] = [
    (
        re.compile(
            r"\b(?:send|bhejo|bhej\s*do|reply\s+to|forward|compose\s+and\s+send)\b.{0,28}"
            r"\b(?:email|emails|mail|gmail|message|msg|whatsapp|dm|sms|tweet|post)\b"
            r"|\b(?:email|emails|mail|gmail|message|msg|whatsapp|dm|sms)\b.{0,28}"
            r"\b(?:send|bhejo|bhej\s*do|forward|kar\s*do)\b"
            r"|ईमेल\s*भेजो|मैसेज\s*भेजो|मेल\s*भेजो",
            re.IGNORECASE | re.UNICODE,
        ),
        "sending an external email or message",
    ),
    (
        re.compile(
            r"\b(?:upload|publish|post\s+karo|live\s+karo|push\s+to\s+prod|deploy\s+to\s+prod|make\s+public)\b"
            r".{0,30}(?:\b(?:video|youtube|reel|short|post|repo|site|app|file|content|story)\b|$)"
            r"|\b(?:video|youtube|reel|short|post|repo|site|app|file|content|story)\b.{0,28}"
            r"\b(?:upload|publish|post\s+karo|live\s+karo|public\s+karo)\b"
            r"|वीडियो\s*अपलोड|अपलोड\s*करो|पब्लिश\s*करो",
            re.IGNORECASE | re.UNICODE,
        ),
        "uploading or publishing content externally",
    ),
    (
        re.compile(
            r"\b(?:delete\s+(?:all|every|my\s+account|account|repo|repository|email|emails|mail|file|files|folder|database|table)"
            r"|remove\s+(?:all|account|repo|email|files?)|wipe|erase|format\s+drive|rm\s+-rf"
            r"|clear\s+(?:all\s+)?(?:memory|notes|history|inbox)"
            r"|(?:saare|all|sab)\s+(?:notes|emails|mails|files|messages)\s+(?:delete|hata|saaf|clear)"
            r"|(?:account|repo|repository|database|table|folder|memory|inbox)\s+(?:delete|clear|wipe|hata)"
            r"|sab\s+(?:delete|clear|hata))\b"
            r"|सब\s*डिलीट|सारे\s*डिलीट|अकाउंट\s*डिलीट|मेमोरी\s*क्लियर",
            re.IGNORECASE | re.UNICODE,
        ),
        "deleting or wiping data",
    ),
]

_CONFIRM_YES_RE = re.compile(
    r"^(?:(?:please|boss|bhai)[,.!?\s]+)*(?:(?:yes|yeah|yep|yup|confirm|confirmed|approve|approved|proceed|execute|go\s+ahead|"
    r"do\s+it|ok|okay|sure|haan|han|ha|kar\s+do|bhej\s+do|delete\s+kar\s+do|upload\s+kar\s+do|"
    r"हाँ|हां|कन्फर्म|कर\s+दो|ठीक\s+है)[,.!?\s]*)+(?:(?:please|boss|bhai)[,.!?\s]*)*$",
    re.IGNORECASE | re.UNICODE,
)

_CONFIRM_NO_RE = re.compile(
    r"^(?:(?:please|boss|bhai)[,.!?\s]+)*(?:(?:no|nope|cancel|cancelled|abort|stop|deny|reject|nahi|nah|na|mat\s+karo|"
    r"rehne\s+do|chhodo|ruk\s+jao|ruko|bas|bass|नहीं|कैंसल|मत\s+करो|रहने\s+दो|रुक\s+जाओ)[,.!?\s]*)+(?:(?:please|boss|bhai)[,.!?\s]*)*$",
    re.IGNORECASE | re.UNICODE,
)


@dataclass
class GuardianDecision:
    requires_confirmation: bool
    reason: str
    action_summary: str
    prompt_text: str


def classify_agent_role(text: str) -> str:
    """Classify a user request into OPERATOR, CREATOR, RESEARCHER, or GENERAL."""
    clean = (text or "").strip()
    if not clean:
        return ROLE_GENERAL
    if _CREATOR_RE.search(clean):
        return ROLE_CREATOR
    if _OPERATOR_RE.search(clean):
        return ROLE_OPERATOR
    if _RESEARCHER_RE.search(clean):
        return ROLE_RESEARCHER
    return ROLE_GENERAL


def classify_with_optional_groq(text: str, api_key: Optional[str] = None) -> str:
    """Classify using deterministic rules first; optionally refine GENERAL via fast Groq."""
    local_role = classify_agent_role(text)
    if local_role != ROLE_GENERAL:
        return local_role

    key = (api_key if api_key is not None else os.getenv("GROQ_API_KEY", "")).strip()
    if not key:
        return local_role

    try:
        import requests

        resp = requests.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            json={
                "model": "llama-3.1-8b-instant",
                "temperature": 0,
                "max_tokens": 8,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "Classify the user command into EXACTLY ONE word from: "
                            "OPERATOR, CREATOR, RESEARCHER, GENERAL."
                        ),
                    },
                    {"role": "user", "content": text.strip()},
                ],
            },
            timeout=3.0,
        )
        if resp.status_code == 200:
            raw = (
                resp.json()
                .get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
                .upper()
            )
            for role in VALID_ROLES:
                if role in raw:
                    return role
    except Exception as exc:
        logger.debug("Optional Groq classifier skipped: %s", exc)

    return local_role


def evaluate_guardian_safety(text: str) -> Optional[GuardianDecision]:
    """Intercept destructive or external actions so Ultron requires voice confirmation."""
    clean = (text or "").strip()
    if not clean:
        return None
    for pattern, reason in _GUARDIAN_RULES:
        if pattern.search(clean):
            compact = clean[:90]
            return GuardianDecision(
                requires_confirmation=True,
                reason=reason,
                action_summary=compact,
                prompt_text=(
                    f'Guardian check boss: "{compact}" ({reason}) के लिए confirmation चाहिए। '
                    'आगे बढ़ने के लिए "Yes" या "Confirm" बोलो, वरना "Cancel" बोलो।'
                ),
            )
    return None


def match_guardian_confirmation(text: str) -> Optional[str]:
    """Return 'confirm', 'cancel', or None for a spoken reply to a Guardian prompt."""
    clean = (text or "").strip()
    if not clean or len(clean) > 48:
        return None
    if _CONFIRM_YES_RE.match(clean):
        return "confirm"
    if _CONFIRM_NO_RE.match(clean):
        return "cancel"
    return None
