const { auth } = require('../config/firebase');

const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const token = authHeader.split(' ')[1];
    // Include disabled/revoked-account checks so deactivation blocks backend
    // requests even while a previously issued ID token is still unexpired.
    const decodedToken = await auth.verifyIdToken(token, true);
    
    req.user = decodedToken; // contains uid, email, etc.
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(401).json({ error: 'Unauthorized' });
  }
};

const requireAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Administrator access required' });
  }

  next();
};

module.exports = { requireAuth, requireAdmin };
