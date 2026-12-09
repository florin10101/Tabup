const express = require('express');
const { db } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snapshot = await db.collection('groups').where('user_id', '==', uid).get();
    
    let groups = [];
    snapshot.forEach(doc => {
      groups.push({ id: doc.id, ...doc.data() });
    });

    // Sort by name
    groups.sort((a, b) => a.name.localeCompare(b.name));

    res.json({ groups });
  } catch (error) {
    console.error('Error fetching groups:', error);
    res.status(500).json({ error: 'Failed to fetch groups' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { name, color } = req.body;

    if (!name) return res.status(400).json({ error: 'Missing name' });

    const newGroupRef = db.collection('groups').doc();
    const newGroup = {
      user_id: uid,
      name,
      color: color || '#6b7280',
      created_at: new Date().toISOString()
    };

    await newGroupRef.set(newGroup);
    res.json({ group: { id: newGroupRef.id, ...newGroup } });
  } catch (error) {
    console.error('Error creating group:', error);
    res.status(500).json({ error: 'Failed to create group' });
  }
});

router.patch('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id, name, color } = req.body;

    if (!id || !name) return res.status(400).json({ error: 'Missing id or name' });

    const docRef = db.collection('groups').doc(id);
    const doc = await docRef.get();

    if (!doc.exists || doc.data().user_id !== uid) {
      return res.status(404).json({ error: 'Group not found' });
    }

    await docRef.update({ name, color });
    const updatedDoc = await docRef.get();

    res.json({ group: { id: updatedDoc.id, ...updatedDoc.data() } });
  } catch (error) {
    console.error('Error updating group:', error);
    res.status(500).json({ error: 'Failed to update group' });
  }
});

router.delete('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id } = req.body;

    if (!id) return res.status(400).json({ error: 'Missing group ID' });

    const docRef = db.collection('groups').doc(id);
    const doc = await docRef.get();

    if (!doc.exists || doc.data().user_id !== uid) {
      return res.status(404).json({ error: 'Group not found' });
    }

    await docRef.delete();
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting group:', error);
    res.status(500).json({ error: 'Failed to delete group' });
  }
});

module.exports = router;
