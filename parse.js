/* Rowkeep receipt parser: turns OCR text into fields. Runs fully on-device. */
(function (root) {
  'use strict';

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  var MON = '(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function validDate(y, m, d) {
    if (y < 100) y += 2000;
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return y + '-' + pad(m) + '-' + pad(d);
  }

  var DATE_RES = [
    // 2026-12-12, 2026/12/12
    { re: /\b(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/, f: function (m) { return validDate(+m[1], +m[2], +m[3]); } },
    // 12/12/2026, 12-12-26, 12.12.26 (US order; swaps if the first number can't be a month)
    { re: /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/, f: function (m) {
        var a = +m[1], b = +m[2], y = +m[3];
        return a > 12 ? validDate(y, b, a) : validDate(y, a, b);
      } },
    // Dec 12, 2026
    { re: new RegExp('\\b' + MON + '\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4}|\\d{2})\\b', 'i'), f: function (m) {
        return validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
      } },
    // 12 Dec 2026
    { re: new RegExp('\\b(\\d{1,2})\\s+' + MON + ',?\\s+(\\d{4}|\\d{2})\\b', 'i'), f: function (m) {
        return validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
      } }
  ];

  var DATE_STRIP = /\b\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b|\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi;

  function findDate(lines) {
    for (var i = 0; i < lines.length; i++) {
      for (var j = 0; j < DATE_RES.length; j++) {
        var m = lines[i].match(DATE_RES[j].re);
        if (m) { var d = DATE_RES[j].f(m); if (d) return d; }
      }
    }
    return '';
  }

  // Fix common OCR slips inside numbers: O->0, l/I->1, S->5 when sandwiched by digits.
  function fixDigits(s) {
    return s.replace(/(\d)[oO](?=\d)/g, '$10').replace(/(\d)[lI|](?=\d)/g, '$11')
            .replace(/(\d)\s*[.,]\s*(\d{2})\b/g, '$1.$2');
  }

  // All money amounts on a line, in order.
  function amounts(line) {
    var s = fixDigits(line.replace(DATE_STRIP, ' '));
    var re = /(-)?\$?\s?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)(\s?-)?/g;
    var out = [], m;
    while ((m = re.exec(s))) {
      var v = parseFloat(m[2].replace(/,/g, '') + '.' + m[3]);
      if (m[1] || m[4]) v = -v;
      out.push(v);
    }
    return out;
  }

  function lastAmount(lines, i) {
    var a = amounts(lines[i]);
    if (a.length) return a[a.length - 1];
    // OCR often puts the amount on the next line
    if (i + 1 < lines.length && !/[a-z]{3,}/i.test(lines[i + 1])) {
      a = amounts(lines[i + 1]);
      if (a.length) return a[a.length - 1];
    }
    return null;
  }

  var TOTAL_RULES = [
    { re: /grand\s*total/i, p: 4 },
    { re: /(amount|amt|balance|total)\s*due/i, p: 3 },
    { re: /\btotal\b/i, p: 2 },
    { re: /\bt[o0]ta[l1]\b/i, p: 1 }
  ];
  var NOT_TOTAL = /sub\s*-?\s*t[o0]ta[l1]|total\s*(tax|sav|saved|discount|items?|qty|quantity|points|units|tip)|items?\s*sold|(tax|savings|discount)\s*total|you\s*saved/i;

  function findTotal(lines) {
    var best = null;
    for (var i = 0; i < lines.length; i++) {
      if (NOT_TOTAL.test(lines[i])) continue;
      for (var r = 0; r < TOTAL_RULES.length; r++) {
        if (TOTAL_RULES[r].re.test(lines[i])) {
          var v = lastAmount(lines, i);
          if (v !== null && v >= 0 && (!best || TOTAL_RULES[r].p > best.p || (TOTAL_RULES[r].p === best.p && v > best.v))) {
            best = { v: v, p: TOTAL_RULES[r].p };
          }
          break;
        }
      }
    }
    return best ? best.v : null;
  }

  function findLabeled(lines, re, exclude) {
    for (var i = 0; i < lines.length; i++) {
      if (re.test(lines[i]) && !(exclude && exclude.test(lines[i]))) {
        var v = lastAmount(lines, i);
        if (v !== null) return v;
      }
    }
    return null;
  }

  function findTax(lines) {
    var total = findLabeled(lines, /total\s*tax|tax\s*total/i);
    if (total !== null) return total;
    var sum = null;
    for (var i = 0; i < lines.length; i++) {
      if (/\b(sales\s*)?tax\b|\bhst\b|\bgst\b|\bvat\b/i.test(lines[i]) &&
          !/taxable|tax\s*(id|#|no)|pre-?tax|non-?tax|tax\s*exempt|before\s*tax/i.test(lines[i])) {
        var v = lastAmount(lines, i);
        if (v !== null) sum = Math.round(((sum || 0) + v) * 100) / 100;
      }
    }
    return sum;
  }

  var SKIP_MERCHANT = /welcome|thank|receipt|store\s*#|st#|tel|phone|www\.|\.com|http|cashier|register|order\s*#|invoice|customer\s*copy|merchant\s*copy|^\s*\d/i;
  var ADDRESS = /\b(st|street|ave|avenue|rd|road|blvd|dr|drive|ln|lane|hwy|highway|pkwy|suite|ste)\b\.?/i;
  var PHONE = /\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}/;

  function titleCase(s) {
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/\b([a-z])/g, function (c) { return c.toUpperCase(); })
            .replace(/'S\b/g, "'s");
  }

  function findMerchant(lines) {
    for (var i = 0; i < Math.min(lines.length, 8); i++) {
      var l = lines[i].replace(/[^\w&'.\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
      var letters = (l.match(/[a-z]/gi) || []).length;
      if (letters < 3 || letters / l.length < 0.6) continue;
      if (SKIP_MERCHANT.test(l) || ADDRESS.test(l) || PHONE.test(lines[i])) continue;
      return titleCase(l.replace(/^[\W_]+|[\W_]+$/g, ''));
    }
    return '';
  }

  var CARDS = [
    [/american\s*express|\bamex\b/i, 'Amex'], [/master\s*card|\bmc\b/i, 'Mastercard'],
    [/\bvisa\b/i, 'Visa'], [/discover/i, 'Discover'], [/apple\s*pay/i, 'Apple Pay'],
    [/google\s*pay/i, 'Google Pay'], [/\bebt\b/i, 'EBT'], [/debit/i, 'Debit'],
    [/credit/i, 'Credit'], [/\bcash\b/i, 'Cash']
  ];

  function findPayment(text) {
    var name = '';
    for (var i = 0; i < CARDS.length; i++) if (CARDS[i][0].test(text)) { name = CARDS[i][1]; break; }
    var last4 = text.match(/(?:[*xX#•]{2,}|ending\s*(?:in)?|acct\s*#?:?)\s*[*xX#•\s]*(\d{4})\b/i);
    if (last4 && name !== 'Cash') return (name || 'Card') + ' ••' + last4[1];
    return name;
  }

  function parseReceipt(text) {
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var subtotal = findLabeled(lines, /sub\s*-?\s*t[o0]ta[l1]/i);
    var tax = findTax(lines);
    var tip = findLabeled(lines, /\b(tip|gratuity)\b/i, /suggest|%\s*=|\d+\s*%/i);
    var total = findTotal(lines);
    if (total === null && subtotal !== null) total = Math.round((subtotal + (tax || 0) + (tip || 0)) * 100) / 100;
    if (total === null) {
      var max = null;
      lines.forEach(function (l) {
        if (/change|cash|tend|paid|savings/i.test(l)) return;
        amounts(l).forEach(function (v) { if (max === null || v > max) max = v; });
      });
      total = max;
    }
    function money(v) { return v === null || v === undefined ? '' : v.toFixed(2); }
    return {
      merchant: findMerchant(lines),
      date: findDate(lines),
      subtotal: money(subtotal),
      tax: money(tax),
      tip: money(tip),
      total: money(total),
      payment: findPayment(text || '')
    };
  }

  var api = { parseReceipt: parseReceipt, amounts: amounts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RowkeepParse = api;
})(this);
