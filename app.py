import os
from flask import Flask, request, jsonify, send_from_directory
from pymongo import MongoClient
import datetime

app = Flask(__name__, static_folder='.')

# Connect to local MongoDB
# Assuming MongoDB is running on the default local port
try:
    client = MongoClient('mongodb://localhost:27017/', serverSelectionTimeoutMS=2000)
    client.server_info() # Trigger exception if cannot connect to db
    print("Connected to MongoDB successfully!")
except Exception as e:
    print(f"Warning: Could not connect to MongoDB. Is it running? Error: {e}")

db = client['virtual_pong']
leaderboard_col = db['leaderboard']

# Serve Frontend Files
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:path>')
def serve_file(path):
    # This will serve style.css, script.js, etc.
    return send_from_directory('.', path)

# API Endpoints
@app.route('/api/leaderboard', methods=['GET'])
def get_leaderboard():
    try:
        # Get top 10 players sorted by wins descending
        leaders = list(leaderboard_col.find({}, {'_id': 0}).sort('wins', -1).limit(10))
        return jsonify(leaders), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/win', methods=['POST'])
def record_win():
    try:
        data = request.json
        player_name = data.get('player_name', 'Anonymous')
        
        if not player_name.strip():
            player_name = 'Anonymous'
            
        # Upsert: Increment wins if player exists and is a human
        if player_name != 'AI Opponent':
            leaderboard_col.update_one(
                {'player_name': player_name},
                {'$inc': {'wins': 1}},
                upsert=True
            )
        
        # Save exact match score results
        matches_col = db['matches']
        matches_col.insert_one({
            'winner': player_name,
            'winner_score': data.get('winner_score', 0),
            'loser': data.get('loser_name', 'Unknown'),
            'loser_score': data.get('loser_score', 0),
            'timestamp': datetime.datetime.utcnow()
        })
        
        return jsonify({"status": "success", "message": f"Win recorded for {player_name}"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    # Run the Flask app on port 5000
    app.run(debug=True, port=5000)
