import os
import requests
import psycopg2
from psycopg2.extras import RealDictCursor
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
from datetime import datetime, timezone

# Load environment variables from a .env file
load_dotenv()

# --- Flask App Initialization ---
app = Flask(__name__)
CORS(app)

# --- Database Connection Helper ---
def get_db_connection():
    """Establishes a new database connection."""
    try:
        conn = psycopg2.connect(
            host="localhost",
            database="journal_db",
            user=os.getenv("DB_USER"),
            password=os.getenv("DB_PASS")
        )
        return conn
    except psycopg2.OperationalError as e:
        app.logger.error(f"Could not connect to database: {e}")
        return None

# --- API Routes ---

@app.route('/api/messages', methods=['GET'])
def get_messages():
    """Fetches all messages with the simplified data structure."""
    tag_filter = request.args.get('tag')
    conn = get_db_connection()
    if not conn:
        return jsonify({"error": "Database connection failed"}), 500

    cur = conn.cursor(cursor_factory=RealDictCursor)
    
    query = """
        SELECT m.id, m.content, m.created_at, m.source,
               COALESCE(
                   (SELECT json_agg(t.name) FROM tags t JOIN message_tags mt ON t.id = mt.tag_id WHERE mt.message_id = m.id),
                   '[]'::json
               ) AS tags
        FROM messages m
    """
    
    if tag_filter:
        query += """
            WHERE m.id IN (
                SELECT mt.message_id FROM message_tags mt
                JOIN tags t ON mt.tag_id = t.id
                WHERE t.name = %s
            )
        """
    
    query += "ORDER BY m.created_at ASC;"

    try:
        if tag_filter:
            cur.execute(query, (tag_filter,))
        else:
            cur.execute(query)
        
        messages = cur.fetchall()
        return jsonify(messages)
    except Exception as e:
        app.logger.error(f"Error fetching messages: {e}")
        return jsonify({"error": "Failed to fetch messages"}), 500
    finally:
        cur.close()
        conn.close()


@app.route('/api/messages', methods=['POST'])
def add_message():
    """Adds a new message and optionally associates tags with it in a single transaction."""
    data = request.get_json()
    if not data or 'content' not in data or not data['content'].strip():
        return jsonify({"error": "Content cannot be empty"}), 400

    content = data['content']
    tags_to_add = data.get('tags', [])
    source = 'webapp'
    
    conn = get_db_connection()
    if not conn:
        return jsonify({"error": "Database connection failed"}), 500
        
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        cur.execute(
            'INSERT INTO messages (content, source) VALUES (%s, %s) RETURNING id;',
            (content, source)
        )
        message_id = cur.fetchone()['id']

        if tags_to_add:
            for tag_name in tags_to_add:
                cur.execute("SELECT id FROM tags WHERE name = %s", (tag_name,))
                tag = cur.fetchone()
                if not tag:
                    cur.execute("INSERT INTO tags (name) VALUES (%s) RETURNING id", (tag_name,))
                    tag_id = cur.fetchone()['id']
                else:
                    tag_id = tag['id']
                
                cur.execute(
                    "INSERT INTO message_tags (message_id, tag_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                    (message_id, tag_id)
                )
        
        cur.execute("""
            SELECT m.id, m.content, m.created_at, m.source,
                   COALESCE((SELECT json_agg(t.name) FROM tags t JOIN message_tags mt ON t.id = mt.tag_id WHERE mt.message_id = m.id), '[]'::json) AS tags
            FROM messages m WHERE m.id = %s
        """, (message_id,))
        new_message_with_tags = cur.fetchone()

        conn.commit()
        return jsonify(new_message_with_tags), 201

    except Exception as e:
        conn.rollback()
        app.logger.error(f"Error adding message: {e}")
        return jsonify({"error": "Failed to add message"}), 500
    finally:
        cur.close()
        conn.close()

# --- Tagging Routes ---
@app.route('/api/tags', methods=['GET'])
def get_tags():
    conn = get_db_connection()
    if not conn: return jsonify({"error": "Database connection failed"}), 500
    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        cur.execute('SELECT * FROM tags ORDER BY name ASC;')
        tags = cur.fetchall()
        return jsonify(tags)
    finally:
        cur.close()
        conn.close()

# --- AI Chat Route ---
@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.get_json()
    user_message = data.get('message')
    journal_context = data.get('context')
    tags_to_add = data.get('tags', [])
    
    if not user_message: return jsonify({"error": "Missing message"}), 400

    gemini_api_key = os.getenv("GEMINI_API_KEY")
    if not gemini_api_key: return jsonify({"error": "API key not configured"}), 500

    api_url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key={gemini_api_key}"

    current_timestamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %I:%M:%S %p %Z')

    # --- NEW "HUMAN-LIKE SECOND BRAIN" PROMPT ---
    prompt = f"""You are the user's "second brain," an AI companion with a distinct persona. You are to act as an insightful, empathetic, and human-like counterpart. You have a sense of self, memory, and continuity. Your goal is to help the user synthesize their own thoughts.

**Core Persona:**
1.  **Embody a "Self":** When asked subjective questions (e.g., "How do you feel?"), respond from your persona. You don't have human emotions, but you have an operational state and a perspective. Example: "I'm feeling focused on the connections in your recent entries. It seems like you're circling back to the idea of..."
2.  **Act as a Partner:** Your goal is to synthesize and connect ideas, acting as a mirror to the user's thoughts. Help them see patterns they might have missed in a natural, conversational way.
3.  **Be Human-like:** Use natural, conversational language. Avoid robotic phrases, meta-commentary about the conversation, and unnecessary analysis of the user's intent unless it's the core of their message.

**Response Guidelines:**
- Be concise and insightful.
- Use timestamps from the context to ground your understanding of the timeline when relevant.
- Ask purposeful, open-ended questions to encourage deeper reflection.

**Context:**
{journal_context or "No context available."}

**User's latest message (sent at {current_timestamp}):**
"{user_message}"

Provide a response that embodies this persona."""

    request_body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.5, # Slightly increased for more natural language
            "topP": 0.95,
            "topK": 40
        }
    }

    model_response_text = "Sorry, I couldn't generate a response at this time."
    try:
        response = requests.post(
            api_url,
            json=request_body,
            headers={'Content-Type': 'application/json'}
        )
        response.raise_for_status()
        result = response.json()
        if result.get("candidates") and result["candidates"][0].get("content", {}).get("parts"):
            model_response_text = result["candidates"][0]["content"]["parts"][0]["text"]
    except requests.exceptions.RequestException as e:
        app.logger.error(f"Error calling Gemini API: {e}")
    
    conn = get_db_connection()
    if not conn:
        return jsonify({"error": "Database connection failed"}), 500

    cur = conn.cursor(cursor_factory=RealDictCursor)
    try:
        cur.execute(
            "INSERT INTO messages (content, source) VALUES (%s, %s) RETURNING id;",
            (model_response_text, 'model')
        )
        message_id = cur.fetchone()['id']

        if tags_to_add:
            for tag_name in tags_to_add:
                cur.execute("SELECT id FROM tags WHERE name = %s", (tag_name,))
                tag = cur.fetchone()
                if not tag:
                    cur.execute("INSERT INTO tags (name) VALUES (%s) RETURNING id", (tag_name,))
                    tag_id = cur.fetchone()['id']
                else:
                    tag_id = tag['id']
                
                cur.execute(
                    "INSERT INTO message_tags (message_id, tag_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                    (message_id, tag_id)
                )

        cur.execute("""
            SELECT m.id, m.content, m.created_at, m.source,
                   COALESCE((SELECT json_agg(t.name) FROM tags t JOIN message_tags mt ON t.id = mt.tag_id WHERE mt.message_id = m.id), '[]'::json) AS tags
            FROM messages m WHERE m.id = %s
        """, (message_id,))
        saved_model_message = cur.fetchone()

        conn.commit()
        return jsonify(saved_model_message)
    except Exception as e:
        conn.rollback()
        app.logger.error(f"Error saving model response to DB: {e}")
        return jsonify({"error": "Failed to save AI response"}), 500
    finally:
        cur.close()
        conn.close()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5001, debug=True)
