import os
from dotenv import load_dotenv

load_dotenv()

from flask import Flask, render_template, jsonify, request
import mysql.connector

app = Flask(__name__)

def get_db():
    return mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD"),
        database=os.getenv("DB_NAME", "OperationSafeHaven"),
        port=int(os.getenv("DB_PORT", "3306"))
    )

def query(sql, values=(), fetch=False):
    db = get_db()
    cursor = db.cursor(dictionary=True)
    cursor.execute(sql, values)
    result = cursor.fetchall() if fetch else None
    db.commit()
    cursor.close()
    db.close()
    return result

@app.route("/")
def home():
    return render_template("index.html")


# DASHBOARD
@app.route("/api/dashboard")
def dashboard():
    return jsonify({
        "residents": query("SELECT * FROM Residents", fetch=True),
        "rooms": query("SELECT * FROM Rooms", fetch=True),
        "staff": query("SELECT * FROM Staff", fetch=True),
        "inventory": query("""
            SELECT i.inventory_id, r.resource_id, r.resource_name,
                   r.category, i.quantity, r.unit, i.last_updated
            FROM Inventory i
            JOIN Resources r ON i.resource_id = r.resource_id
        """, fetch=True),
        "incidents": query("SELECT * FROM Emergency_Incidents", fetch=True),
        "medical": query("""
            SELECT m.record_id, r.name, m.resident_id,
                   m.diagnosis, m.treatment, m.record_date
            FROM Medical_Records m
            JOIN Residents r ON m.resident_id = r.resident_id
        """, fetch=True),
        "assignments": query("""
            SELECT a.assignment_id, a.resident_id, a.room_id,
                   r.name, rm.room_number, a.assigned_date
            FROM Room_Assignments a
            JOIN Residents r ON a.resident_id = r.resident_id
            JOIN Rooms rm ON a.room_id = rm.room_id
        """, fetch=True),
        "schedules": query("""
            SELECT d.schedule_id, s.name, d.staff_id,
                   d.duty_date, d.shift
            FROM Duty_Schedules d
            JOIN Staff s ON d.staff_id = s.staff_id
        """, fetch=True)
    })


# RESIDENTS
@app.route("/api/residents", methods=["POST"])
def add_resident():
    data = request.get_json()
    query("""
        INSERT INTO Residents (name, age, gender, entry_date)
        VALUES (%s, %s, %s, CURDATE())
    """, (data["name"], data["age"], data["gender"]))
    return jsonify(message="Resident added successfully!"), 201


@app.route("/api/residents/<int:rid>", methods=["PUT"])
def edit_resident(rid):
    data = request.get_json()
    query("""
        UPDATE Residents SET name=%s, age=%s, gender=%s
        WHERE resident_id=%s
    """, (data["name"], data["age"], data["gender"], rid))
    return jsonify(message="Resident updated successfully!")


@app.route("/api/residents/<int:rid>", methods=["DELETE"])
def delete_resident(rid):
    query("DELETE FROM Room_Assignments WHERE resident_id=%s", (rid,))
    query("DELETE FROM Medical_Records WHERE resident_id=%s", (rid,))
    query("DELETE FROM Residents WHERE resident_id=%s", (rid,))
    return jsonify(message="Resident deleted successfully!")


# ROOM ALLOCATION
@app.route("/api/assignments", methods=["POST"])
def add_assignment():
    data = request.get_json()
    resident_id = data["resident_id"]
    room_id = data["room_id"]

    db = get_db()
    cursor = db.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT * FROM Residents
            WHERE resident_id=%s AND status='Active'
        """, (resident_id,))
        if not cursor.fetchone():
            return jsonify(message="Resident not found or inactive."), 400

        cursor.execute("""
            SELECT * FROM Rooms WHERE room_id=%s FOR UPDATE
        """, (room_id,))
        room = cursor.fetchone()

        if not room:
            return jsonify(message="Room not found."), 404

        cursor.execute("""
            SELECT COUNT(*) AS total FROM Room_Assignments
            WHERE room_id=%s
        """, (room_id,))
        occupied = cursor.fetchone()["total"]

        cursor.execute("""
            SELECT COUNT(*) AS total FROM Room_Assignments
            WHERE resident_id=%s
        """, (resident_id,))
        already_assigned = cursor.fetchone()["total"]

        if already_assigned:
            return jsonify(message="This resident already has a room."), 400

        if occupied >= room["capacity"]:
            return jsonify(message="This room has reached its capacity."), 400

        cursor.execute("""
            INSERT INTO Room_Assignments
            (resident_id, room_id, assigned_date)
            VALUES (%s, %s, CURDATE())
        """, (resident_id, room_id))

        occupied += 1
        availability = "Occupied" if occupied >= room["capacity"] else "Available"

        cursor.execute("""
            UPDATE Rooms SET availability=%s WHERE room_id=%s
        """, (availability, room_id))

        db.commit()
        return jsonify(message="Resident assigned successfully!"), 201

    except Exception as error:
        db.rollback()
        return jsonify(message=str(error)), 500
    finally:
        cursor.close()
        db.close()


# STAFF
@app.route("/api/staff", methods=["POST"])
def add_staff():
    data = request.get_json()
    query("""
        INSERT INTO Staff (name, department, designation, contact)
        VALUES (%s, %s, %s, %s)
    """, (data["name"], data["department"],
          data["designation"], data["contact"]))
    return jsonify(message="Staff member added!"), 201


@app.route("/api/staff/<int:sid>", methods=["DELETE"])
def delete_staff(sid):
    query("DELETE FROM Duty_Schedules WHERE staff_id=%s", (sid,))
    query("DELETE FROM Staff WHERE staff_id=%s", (sid,))
    return jsonify(message="Staff member deleted!")


# INVENTORY
@app.route("/api/inventory", methods=["POST"])
def add_inventory():
    data = request.get_json()
    db = get_db()
    cursor = db.cursor()

    cursor.execute("""
        INSERT INTO Resources (resource_name, category, unit)
        VALUES (%s, %s, %s)
    """, (data["resource_name"], data["category"], data["unit"]))

    resource_id = cursor.lastrowid

    cursor.execute("""
        INSERT INTO Inventory (resource_id, quantity, last_updated)
        VALUES (%s, %s, CURDATE())
    """, (resource_id, data["quantity"]))

    db.commit()
    cursor.close()
    db.close()
    return jsonify(message="Resource added to inventory!"), 201


@app.route("/api/inventory/consume", methods=["POST"])
def consume_inventory():
    data = request.get_json()
    resource_id = data["resource_id"]
    amount = int(data["quantity"])

    if amount <= 0:
        return jsonify(message="Enter a quantity greater than zero."), 400

    db = get_db()
    cursor = db.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT * FROM Inventory
            WHERE resource_id=%s FOR UPDATE
        """, (resource_id,))
        item = cursor.fetchone()

        if not item or item["quantity"] < amount:
            return jsonify(message="Insufficient stock available."), 400

        cursor.execute("""
            UPDATE Inventory
            SET quantity=quantity-%s, last_updated=CURDATE()
            WHERE resource_id=%s
        """, (amount, resource_id))

        cursor.execute("""
            INSERT INTO Resource_Consumption
            (resource_id, quantity_used, consumption_date)
            VALUES (%s, %s, CURDATE())
        """, (resource_id, amount))

        db.commit()
        return jsonify(message="Stock consumption recorded!")
    except Exception as error:
        db.rollback()
        return jsonify(message=str(error)), 500
    finally:
        cursor.close()
        db.close()


# MEDICAL RECORDS
@app.route("/api/medical", methods=["POST"])
def add_medical():
    data = request.get_json()
    query("""
        INSERT INTO Medical_Records
        (resident_id, diagnosis, treatment, record_date)
        VALUES (%s, %s, %s, CURDATE())
    """, (data["resident_id"], data["diagnosis"], data["treatment"]))
    return jsonify(message="Medical record saved!"), 201


# EMERGENCY INCIDENTS
@app.route("/api/incidents", methods=["POST"])
def add_incident():
    data = request.get_json()
    query("""
        INSERT INTO Emergency_Incidents
        (incident_type, description, incident_date, status)
        VALUES (%s, %s, CURDATE(), %s)
    """, (data["incident_type"], data["description"], data["status"]))
    return jsonify(message="Incident recorded!"), 201


@app.route("/api/incidents/<int:iid>", methods=["PUT"])
def update_incident(iid):
    data = request.get_json()
    query("""
        UPDATE Emergency_Incidents SET status=%s
        WHERE incident_id=%s
    """, (data["status"], iid))
    return jsonify(message="Incident status updated!")


# DUTY SCHEDULES
@app.route("/api/schedules", methods=["POST"])
def add_schedule():
    data = request.get_json()
    query("""
        INSERT INTO Duty_Schedules (staff_id, duty_date, shift)
        VALUES (%s, %s, %s)
    """, (data["staff_id"], data["duty_date"], data["shift"]))
    return jsonify(message="Duty schedule created!"), 201


if __name__ == "__main__":
    app.run(debug=True)
