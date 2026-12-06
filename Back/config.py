import os
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(__file__)
load_dotenv(os.path.join(BASE_DIR, ".env"))

# Supabase
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")


# Groq
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")

# Sarvam
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")

# Model (Model 2: robust_crop_model.keras + class_names.json)
MODEL_PATH = os.path.join(os.path.dirname(__file__), "model2", "robust_crop_model.keras")
CLASS_NAMES_PATH = os.path.join(os.path.dirname(__file__), "model2", "class_names.json")

# Plant classes reference
PLANT_CLASSES = [
    "corn_blight",
    "corn_common_rust",
    "corn_healthy",
    "potato_early_blight",
    "potato_healthy",
    "potato_late_blight",
    "rice_bacterial_blight",
    "rice_brown_spot",
    "rice_healthy",
    "rice_leaf_blast",
    "rice_tungro",
    "tomato_early_blight",
    "tomato_healthy",
    "tomato_late_blight",
]
