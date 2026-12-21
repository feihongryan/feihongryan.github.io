/* Small progressive enhancements; all essential navigation is plain HTML. */
(function () {
    var path = window.location.pathname;
    var section = 'blog';

    if (path.indexOf('/music/') !== -1) {
        section = 'music';
    } else if (path.indexOf('/lab/') !== -1) {
        section = 'lab';
    }

    document.body.dataset.section = section;

    var current = document.querySelector('.site-nav-link.nav-' + section);
    if (current) {
        current.setAttribute('aria-current', 'page');
    }

    var count = document.querySelector('.feed-count');
    if (count) {
        var posts = document.querySelectorAll('.post-card').length;
        count.textContent = String(posts).padStart(2, '0') + ' 篇';
    }

    var year = document.querySelector('[data-current-year]');
    if (year) {
        year.textContent = String(new Date().getFullYear());
    }
})();
