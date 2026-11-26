const express = require('express');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// Identity comes from Django JWT only; Node never issues or stores credentials.
router.get('/me', authMiddleware, (req, res) => {
  res.json({ success: true, data: req.user });
});

module.exports = router;
