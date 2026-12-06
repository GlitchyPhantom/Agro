"""
Sarvam Router - Multilingual translation, TTS, and STT endpoints.
"""

from fastapi import APIRouter, HTTPException, File, UploadFile, Form
from pydantic import BaseModel
from typing import Optional
import base64
from services.sarvam_service import (
    translate_text,
    text_to_speech,
    speech_to_text,
    get_supported_languages,
)
from services.groq_service import transcribe_audio

router = APIRouter(prefix="/api", tags=["multilingual"])


class TranslateRequest(BaseModel):
    text: str
    source_lang: str = "en"
    target_lang: str = "hi"


class TTSRequest(BaseModel):
    text: str
    language: str = "hi"


class STTRequest(BaseModel):
    audio: str  # base64 encoded audio
    language: str = "hi"


@router.get("/languages")
async def languages():
    """Get list of supported languages."""
    return {"languages": get_supported_languages()}


@router.post("/translate")
async def translate(request: TranslateRequest):
    """Translate text between Indian languages."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    try:
        translated = await translate_text(
            request.text, request.source_lang, request.target_lang
        )
        return {"translated_text": translated, "target_lang": request.target_lang}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Translation error: {str(e)}")


@router.post("/tts")
async def tts(request: TTSRequest):
    """Convert text to speech. Returns base64 audio."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    try:
        audio_base64 = await text_to_speech(request.text, request.language)
        return {"audio": audio_base64, "language": request.language}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"TTS error: {str(e)}")


@router.post("/stt")
async def stt(request: STTRequest):
    """Convert speech to text using Groq Whisper (100% Whisper). Accepts base64 audio."""
    if not request.audio:
        raise HTTPException(status_code=400, detail="Audio data required")

    try:
        raw_audio = request.audio
        if "," in raw_audio:
            raw_audio = raw_audio.split(",", 1)[1]
        audio_bytes = base64.b64decode(raw_audio)
        result = await transcribe_audio(audio_bytes, filename="audio.m4a", language=request.language)
        return result
    except Exception as groq_err:
        raise HTTPException(status_code=500, detail=f"Whisper STT error: {str(groq_err)}")


@router.post("/stt/upload")
async def stt_upload(
    file: UploadFile = File(...),
    language: Optional[str] = Form("auto"),
):
    """Convert speech to text from an uploaded audio file using Groq Whisper."""
    try:
        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="Uploaded file is empty")

        filename = file.filename or "recording.m4a"
        result = await transcribe_audio(file_bytes, filename=filename, language=language)
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Transcription error: {str(e)}")

