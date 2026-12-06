
from datetime import date, datetime, timezone
import hashlib
import hmac
import json
import re
import warnings

from pathlib import Path

import pytesseract
from pytesseract import Output
from PIL import Image, ImageOps, UnidentifiedImageError
from pdf2image import convert_from_path
from pypdf import PdfReader
from cryptography.fernet import Fernet

from sqlalchemy.exc import IntegrityError

from app.extensions import db
from app.models.ocr_result import OCRResult
from app.models.verification import IdentityFingerprint


MAX_PDF_PAGES = 20
MAX_IMAGE_PIXELS = 30_000_000
OCR_LANGUAGES = "eng+hin"


class OCRProcessingError(Exception):
    pass


class IdentityValidationError(ValueError):
    def __init__(self, reason_code: str, message: str):
        super().__init__(message)
        self.reason_code = reason_code


CONFIRM_ALLOWED_FIELDS = {
    "document_number",
    "detected_type",
    "full_name",
    "date_of_birth",
    "expiry_date",
}


def classify_ocr_confidence(average_confidence: float | None) -> str:
    if average_confidence is None:
        return "UNKNOWN"
    if average_confidence >= 75.0:
        return "HIGH"
    if average_confidence >= 50.0:
        return "MEDIUM"
    return "LOW"


def validate_pan_number(value: str) -> tuple[bool, str | None, str | None]:
    normalized = re.sub(r"\s+", "", value or "").upper()
    if not re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", normalized):
        return False, None, "INVALID_PAN_FORMAT"
    return True, normalized, None


def validate_aadhaar_number(value: str) -> tuple[bool, str | None, str | None]:
    normalized = re.sub(r"[\s-]+", "", value or "")
    if not re.fullmatch(r"[2-9][0-9]{11}", normalized):
        return False, None, "INVALID_AADHAAR_FORMAT"
    return True, normalized, None


def validate_passport_number(
    value: str,
    country: str = "IN",
) -> tuple[bool, str | None, str | None]:
    normalized = re.sub(r"[\s-]+", "", value or "").upper()
    pattern = r"[A-Z][0-9]{7}" if country.upper() == "IN" else r"[A-Z0-9]{6,12}"
    if not re.fullmatch(pattern, normalized):
        return False, None, "INVALID_PASSPORT_FORMAT"
    return True, normalized, None


def validate_document_number(
    document_type: str,
    value: str,
    country: str = "IN",
) -> tuple[bool, str | None, str | None]:
    if not isinstance(value, str) or not value.strip():
        return False, None, "INVALID_DOCUMENT_NUMBER"

    doc_type = (document_type or "").upper()
    if doc_type == "PAN_CARD":
        return validate_pan_number(value)
    if doc_type == "AADHAAR":
        return validate_aadhaar_number(value)
    if doc_type == "PASSPORT":
        return validate_passport_number(value, country=country)

    normalized = re.sub(r"[^A-Z0-9]", "", value.upper())
    if not (5 <= len(normalized) <= 20):
        return False, None, "INVALID_DOCUMENT_NUMBER"
    return True, normalized, None


def validate_date_of_birth(value: str) -> tuple[bool, str | None, str | None]:
    if not isinstance(value, str):
        return False, None, "INVALID_DATE_OF_BIRTH"
    raw = value.strip()
    try:
        parsed = date.fromisoformat(raw)
    except ValueError:
        return False, None, "INVALID_DATE_OF_BIRTH"

    today = datetime.now(timezone.utc).date()
    if parsed >= today:
        return False, None, "INVALID_DATE_OF_BIRTH"

    age_years = (today - parsed).days / 365.2425
    if age_years < 13 or age_years > 120:
        return False, None, "INVALID_DATE_OF_BIRTH"

    return True, parsed.isoformat(), None


def validate_expiry_date(value: str) -> tuple[bool, str | None, str | None]:
    if not isinstance(value, str):
        return False, None, "INVALID_EXPIRY_DATE"
    raw = value.strip()
    try:
        parsed = date.fromisoformat(raw)
    except ValueError:
        return False, None, "INVALID_EXPIRY_DATE"

    today = datetime.now(timezone.utc).date()
    try:
        max_date = today.replace(year=today.year + 30)
    except ValueError:
        max_date = today.replace(year=today.year + 30, day=28)

    if parsed < today or parsed > max_date:
        return False, None, "INVALID_EXPIRY_DATE"

    return True, parsed.isoformat(), None


def validate_full_name(value: str) -> tuple[bool, str | None, str | None]:
    if not isinstance(value, str):
        return False, None, "INVALID_FULL_NAME"
    cleaned = " ".join(value.strip().split())
    if len(cleaned) < 2 or len(cleaned) > 120:
        return False, None, "INVALID_FULL_NAME"
    if any(ord(ch) < 32 for ch in cleaned):
        return False, None, "INVALID_FULL_NAME"
    return True, cleaned, None


def validate_identity_fields(
    fields: dict,
    document_type: str,
    issuing_country: str,
) -> tuple[bool, dict, dict]:
    """Validate structured identity fields using shared format & date-bound rules."""
    if not isinstance(fields, dict):
        return False, {}, {"valid": False, "checks": {}, "errors": ["OCR_DATA_MISSING"]}

    unexpected = set(fields) - CONFIRM_ALLOWED_FIELDS
    if unexpected:
        return False, {}, {"valid": False, "checks": {}, "errors": ["UNKNOWN_FIELD"]}

    effective_type = (fields.get("detected_type") or document_type).upper()
    checks: dict[str, str] = {}
    errors: list[str] = []
    normalized: dict[str, str | None] = {
        "detected_type": effective_type,
    }

    doc_num = fields.get("document_number")
    if doc_num is not None and str(doc_num).strip():
        ok, norm_num, err = validate_document_number(
            effective_type,
            str(doc_num),
            country=issuing_country,
        )
        checks["document_number"] = "VALID" if ok else "INVALID"
        if ok:
            normalized["document_number"] = norm_num
        elif err:
            errors.append(err)
    else:
        checks["document_number"] = "NOT_PROVIDED"
        normalized["document_number"] = None

    if "full_name" in fields and fields.get("full_name") is not None and str(fields.get("full_name")).strip():
        ok, norm_name, err = validate_full_name(str(fields["full_name"]))
        checks["full_name"] = "VALID" if ok else "INVALID"
        if ok:
            normalized["full_name"] = norm_name
        elif err:
            errors.append(err)
    else:
        checks["full_name"] = "NOT_PROVIDED"
        normalized["full_name"] = None

    if "date_of_birth" in fields and fields.get("date_of_birth") is not None and str(fields.get("date_of_birth")).strip():
        ok, norm_dob, err = validate_date_of_birth(str(fields["date_of_birth"]))
        checks["date_of_birth"] = "VALID" if ok else "INVALID"
        if ok:
            normalized["date_of_birth"] = norm_dob
        elif err:
            errors.append(err)
    else:
        checks["date_of_birth"] = "NOT_PROVIDED"
        normalized["date_of_birth"] = None

    if "expiry_date" in fields and fields.get("expiry_date") is not None and str(fields.get("expiry_date")).strip():
        ok, norm_exp, err = validate_expiry_date(str(fields["expiry_date"]))
        checks["expiry_date"] = "VALID" if ok else "INVALID"
        if ok:
            normalized["expiry_date"] = norm_exp
        elif err:
            errors.append(err)
    else:
        checks["expiry_date"] = "NOT_PROVIDED"
        normalized["expiry_date"] = None

    all_valid = len(errors) == 0
    return all_valid, normalized, {
        "valid": all_valid,
        "checks": checks,
        "errors": errors,
    }


def _get_fernet(encryption_key: str):
    if not encryption_key:
        raise OCRProcessingError(
            "OCR encryption key is not configured."
        )

    try:
        return Fernet(encryption_key.encode("utf-8"))
    except Exception as exc:
        raise OCRProcessingError(
            "OCR encryption key is invalid."
        ) from exc


def _validate_image_size(image: Image.Image):
    width, height = image.size

    if width <= 0 or height <= 0:
        raise OCRProcessingError("Invalid image dimensions.")

    if width * height > MAX_IMAGE_PIXELS:
        raise OCRProcessingError(
            "Image exceeds the permitted pixel limit."
        )


def _ocr_image(image: Image.Image):
    _validate_image_size(image)

    prepared = ImageOps.exif_transpose(image).convert("RGB")

    try:
        data = pytesseract.image_to_data(
            prepared,
            lang=OCR_LANGUAGES,
            config="--oem 1 --psm 6",
            output_type=Output.DICT,
            timeout=30,
        )
    except Exception as exc:
        raise OCRProcessingError(
            "Tesseract could not process the document."
        ) from exc
    finally:
        prepared.close()

    words = []
    confidence_values = []

    for text, confidence in zip(data["text"], data["conf"]):
        text = text.strip()

        if not text:
            continue

        words.append(text)

        try:
            confidence_value = float(confidence)

            if confidence_value >= 0:
                confidence_values.append(confidence_value)

        except (TypeError, ValueError):
            continue

    extracted_text = " ".join(words)

    average_confidence = (
        sum(confidence_values) / len(confidence_values)
        if confidence_values
        else None
    )

    return extracted_text, average_confidence


def _process_pdf(file_path: Path):
    try:
        reader = PdfReader(str(file_path), strict=True)

        if reader.is_encrypted:
            raise OCRProcessingError(
                "Encrypted PDFs cannot be processed."
            )

        page_count = len(reader.pages)

        if page_count < 1 or page_count > MAX_PDF_PAGES:
            raise OCRProcessingError(
                "PDF page count is outside the permitted range."
            )

        pages = convert_from_path(
            str(file_path),
            dpi=200,
            fmt="png",
            first_page=1,
            last_page=page_count,
            thread_count=1,
            timeout=90,
            use_pdftocairo=True,
        )

    except OCRProcessingError:
        raise
    except Exception as exc:
        raise OCRProcessingError(
            "PDF rendering failed."
        ) from exc

    page_texts = []
    page_confidences = []

    try:
        for page in pages:
            try:
                text, confidence = _ocr_image(page)

                if text:
                    page_texts.append(text)

                if confidence is not None:
                    page_confidences.append(confidence)

            finally:
                page.close()

    finally:
        for page in pages:
            try:
                page.close()
            except Exception:
                pass

    average_confidence = (
        sum(page_confidences) / len(page_confidences)
        if page_confidences
        else None
    )

    return (
        "\n\n".join(page_texts),
        average_confidence,
        page_count,
    )


def _process_image(file_path: Path):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter(
                "error",
                Image.DecompressionBombWarning,
            )

            with Image.open(file_path) as image:
                if image.format not in {"JPEG", "PNG"}:
                    raise OCRProcessingError(
                        "Unsupported image format."
                    )

                image.load()
                text, confidence = _ocr_image(image)

    except OCRProcessingError:
        raise

    except (
        OSError,
        UnidentifiedImageError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise OCRProcessingError(
            "Image could not be processed."
        ) from exc

    return text, confidence, 1


def _extract_identity_candidate(text: str, document_type: str, country: str):
    """
    Conservative first-stage extraction.

    Supported initially:
    - Indian PAN card
    - Indian Aadhaar number
    - Indian passport

    Driving licence extraction is intentionally not automated yet.
    Formats vary and false matches could create incorrect duplicate flags.
    """

    if country != "IN":
        return {
            "status": "UNSUPPORTED",
            "document_number": None,
            "detected_type": None,
        }

    document_type = document_type.upper()

    pan_matches = set(
        re.findall(
            r"(?<![A-Z0-9])[A-Z]{5}[0-9]{4}[A-Z](?![A-Z0-9])",
            text.upper(),
        )
    )

    aadhaar_matches = set()

    for match in re.findall(
        r"(?<!\d)(?:\d{4}[\s-]?){2}\d{4}(?!\d)",
        text,
    ):
        normalized = re.sub(r"\D", "", match)

        if len(normalized) == 12:
            aadhaar_matches.add(normalized)

    passport_matches = set(
        re.findall(
            r"(?<![A-Z0-9])[A-Z][0-9]{7}(?![A-Z0-9])",
            text.upper(),
        )
    )

    candidates = []

    if document_type == "PAN_CARD":
        candidates = [
            ("PAN_CARD", value)
            for value in pan_matches
        ]

    elif document_type == "AADHAAR":
        candidates = [
            ("AADHAAR", value)
            for value in aadhaar_matches
        ]

    elif document_type == "PASSPORT":
        candidates = [
            ("PASSPORT", value)
            for value in passport_matches
        ]

    elif document_type == "NATIONAL_ID":
        candidates.extend(
            ("PAN_CARD", value)
            for value in pan_matches
        )
        candidates.extend(
            ("AADHAAR", value)
            for value in aadhaar_matches
        )

    else:
        return {
            "status": "UNSUPPORTED",
            "document_number": None,
            "detected_type": None,
        }

    # Remove duplicate candidate pairs.
    candidates = list(set(candidates))

    if not candidates:
        return {
            "status": "NOT_FOUND",
            "document_number": None,
            "detected_type": None,
        }

    if len(candidates) > 1:
        return {
            "status": "AMBIGUOUS",
            "document_number": None,
            "detected_type": None,
        }

    detected_type, document_number = candidates[0]

    return {
        "status": "EXTRACTED",
        "document_number": document_number,
        "detected_type": detected_type,
    }


def _create_identity_fingerprint(
    document_number: str,
    detected_type: str,
    country: str,
    hmac_secret: str,
):
    if not hmac_secret:
        raise OCRProcessingError(
            "Identity fingerprint key is not configured."
        )

    normalized_number = re.sub(
        r"[^A-Z0-9]",
        "",
        document_number.upper(),
    )

    fingerprint_input = (
        f"{country.upper()}|"
        f"{detected_type.upper()}|"
        f"{normalized_number}"
    )

    return hmac.new(
        hmac_secret.encode("utf-8"),
        fingerprint_input.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def _register_fingerprint(
    fingerprint: str,
    submission,
):
    existing = (
        IdentityFingerprint.query
        .filter_by(fingerprint=fingerprint)
        .first()
    )

    if existing:
        submission.duplicate_detected = True
        submission.status = "UNDER_REVIEW"
        return True

    fingerprint_record = IdentityFingerprint(
        fingerprint=fingerprint,
        user_id=submission.user_id,
        submission_id=submission.id,
    )

    # A nested transaction protects the OCR result from a uniqueness
    # race if two uploads attempt to register the same fingerprint.
    try:
        with db.session.begin_nested():
            db.session.add(fingerprint_record)
            db.session.flush()

        return False

    except IntegrityError:
        existing = (
            IdentityFingerprint.query
            .filter_by(fingerprint=fingerprint)
            .first()
        )

        if not existing:
            raise

        submission.duplicate_detected = True
        submission.status = "UNDER_REVIEW"
        return True


def process_submission_ocr(
    submission,
    storage_directory: str,
    encryption_key: str,
    hmac_secret: str,
):
    storage_root = Path(storage_directory).resolve()
    file_path = (storage_root / submission.storage_key).resolve()

    if file_path.parent != storage_root or not file_path.is_file():
        raise OCRProcessingError(
            "Stored document could not be located."
        )

    fernet = _get_fernet(encryption_key)

    if submission.mime_type == "application/pdf":
        text, confidence, page_count = _process_pdf(file_path)

    elif submission.mime_type in {"image/jpeg", "image/png"}:
        text, confidence, page_count = _process_image(file_path)

    else:
        raise OCRProcessingError(
            "Unsupported document type."
        )

    if not text.strip():
        raise OCRProcessingError(
            "No readable text was detected."
        )

    encrypted_text = fernet.encrypt(
        text.encode("utf-8")
    ).decode("utf-8")

    candidate = _extract_identity_candidate(
        text=text,
        document_type=submission.document_type,
        country=submission.issuing_country,
    )

    confidence_level = classify_ocr_confidence(confidence)
    _, normalized_fields, validation_metadata = validate_identity_fields(
        {
            "document_number": candidate["document_number"],
            "detected_type": candidate["detected_type"] or submission.document_type,
        },
        document_type=submission.document_type,
        issuing_country=submission.issuing_country,
    )

    identity_payload = {
        "document_number": normalized_fields.get("document_number"),
        "detected_type": candidate["detected_type"],
        "full_name": None,
        "date_of_birth": None,
        "expiry_date": None,
        "confidence": {
            "average_confidence": confidence,
            "level": confidence_level,
        },
        "validation": validation_metadata,
    }

    encrypted_identity_data = fernet.encrypt(
        json.dumps(identity_payload).encode("utf-8")
    ).decode("utf-8")

    # Fingerprints are registered only when the creator confirms the submission.
    result = OCRResult(
        submission_id=submission.id,
        encrypted_text=encrypted_text,
        encrypted_identity_data=encrypted_identity_data,
        extraction_status=candidate["status"],
        average_confidence=confidence,
        language=OCR_LANGUAGES,
        page_count=page_count,
    )

    db.session.add(result)

    submission.ocr_status = "COMPLETED"
    submission.ocr_confidence = confidence
    submission.status = "AWAITING_CONFIRMATION"

    return result


def decrypt_identity_payload(
    encrypted_value: str | None,
    encryption_key: str,
) -> dict | None:
    if not encrypted_value:
        return None
    fernet = _get_fernet(encryption_key)
    decrypted = fernet.decrypt(encrypted_value.encode("utf-8")).decode("utf-8")
    return json.loads(decrypted)


def confirm_submission_identity(
    *,
    submission,
    ocr_result: OCRResult | None,
    submitted_fields: dict,
    encryption_key: str,
    hmac_secret: str,
):
    """
    Validate creator-confirmed/corrected identity fields, encrypt corrections,
    detect material mismatches, and register fingerprints at confirmation time.
    """
    if not isinstance(submitted_fields, dict) or not submitted_fields:
        raise IdentityValidationError(
            "OCR_DATA_MISSING",
            "Confirmation payload must include identity fields.",
        )

    unexpected = set(submitted_fields) - CONFIRM_ALLOWED_FIELDS
    if unexpected:
        raise IdentityValidationError(
            "UNKNOWN_FIELD",
            "Unsupported confirmation fields provided.",
        )

    all_valid, normalized, validation_metadata = validate_identity_fields(
        submitted_fields,
        document_type=submission.document_type,
        issuing_country=submission.issuing_country,
    )
    if not all_valid:
        first_err = validation_metadata["errors"][0] if validation_metadata["errors"] else "INVALID_DOCUMENT_NUMBER"
        raise IdentityValidationError(
            first_err,
            "One or more identity fields failed validation.",
        )

    original_payload = None
    if ocr_result and ocr_result.encrypted_identity_data:
        original_payload = decrypt_identity_payload(
            ocr_result.encrypted_identity_data,
            encryption_key,
        )

    # Check material mismatch against original OCR extraction (if present).
    mismatch = False
    if original_payload:
        orig_num = original_payload.get("document_number")
        corr_num = normalized.get("document_number")
        if orig_num and corr_num:
            norm_orig = re.sub(r"[^A-Z0-9]", "", str(orig_num).upper())
            norm_corr = re.sub(r"[^A-Z0-9]", "", str(corr_num).upper())
            if norm_orig != norm_corr:
                mismatch = True
        for date_field in ("date_of_birth", "expiry_date"):
            orig_val = original_payload.get(date_field)
            corr_val = normalized.get(date_field)
            if orig_val and corr_val and str(orig_val) != str(corr_val):
                mismatch = True

    now = datetime.now(timezone.utc)
    fernet = _get_fernet(encryption_key)
    corrected_payload = {
        **normalized,
        "validation": validation_metadata,
        "confirmed_at": now.isoformat(),
    }
    encrypted_corrected = fernet.encrypt(
        json.dumps(corrected_payload).encode("utf-8")
    ).decode("utf-8")

    if ocr_result:
        ocr_result.encrypted_corrected_data = encrypted_corrected
        ocr_result.corrected_at = now
    else:
        ocr_result = OCRResult(
            submission_id=submission.id,
            encrypted_corrected_data=encrypted_corrected,
            corrected_at=now,
            extraction_status="UNSUPPORTED",
            language=OCR_LANGUAGES,
            page_count=1,
        )
        db.session.add(ocr_result)

    submission.confirmed_at = now
    submission.correction_mismatch = mismatch
    submission.status = "PENDING_REVIEW"

    # Check duplicates against BOTH original OCR number and corrected number.
    candidate_numbers: list[tuple[str, str]] = []
    if original_payload and original_payload.get("document_number"):
        orig_type = (
            original_payload.get("detected_type") or submission.document_type
        ).upper()
        candidate_numbers.append((orig_type, str(original_payload["document_number"])))

    if normalized.get("document_number"):
        corr_type = (
            normalized.get("detected_type") or submission.document_type
        ).upper()
        candidate_numbers.append((corr_type, str(normalized["document_number"])))

    fingerprints_to_register: list[str] = []
    seen_fps: set[str] = set()
    for doc_t, doc_n in candidate_numbers:
        fp = _create_identity_fingerprint(
            document_number=doc_n,
            detected_type=doc_t,
            country=submission.issuing_country,
            hmac_secret=hmac_secret,
        )
        if fp not in seen_fps:
            seen_fps.add(fp)
            fingerprints_to_register.append(fp)

    # Check existing fingerprints first; if any match, flag duplicate & move to UNDER_REVIEW.
    duplicate_found = False
    for fp in fingerprints_to_register:
        existing = IdentityFingerprint.query.filter_by(fingerprint=fp).first()
        if existing and existing.submission_id != submission.id:
            duplicate_found = True
            break

    if duplicate_found:
        submission.duplicate_detected = True
        submission.status = "UNDER_REVIEW"
    elif fingerprints_to_register:
        # Register the confirmed/corrected fingerprint (last in list if both differ, or both if unique)
        for fp in fingerprints_to_register:
            if _register_fingerprint(fingerprint=fp, submission=submission):
                break

    return ocr_result
