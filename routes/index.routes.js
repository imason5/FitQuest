const express = require("express");
const router = express.Router();

/* GET home page */
router.get("/", (req, res, next) => {
  res.render("index", { navSwitch: Boolean(req.user) }); // If navSwitch is true, then switch navbar for logged-in user
});

module.exports = router;
