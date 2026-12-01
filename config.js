/* =====================================================================
   WEEKLY SETTINGS - the ONLY file that changes each week.
   days   : open bake days, e.g. ['Saturday, Nov 21']. Empty [] = ordering closed.
   flavor : this week's flavor. photo: 'flavor.jpg' (file uploaded next to this one) or '' for none.
   cap    : how many rolls you will bake for that group (null = no limit).
            The page shows "N left" and turns red at lowAt or fewer.
            You or Claude lower the cap number as orders come in, then redeploy.
   soldOut: true = shows SOLD OUT and blocks ordering for that group.
   ===================================================================== */
window.GC = {
  accessKey: 'e91a8455-fa63-4fc6-a707-c33f9ef72cc3',
  phoneShow: '(816) 366-8318',
  phoneTxt: '+18163668318',
  lowAt: 5,
  days: [],
  flavor: {
    name: 'Cast Away',
    desc: 'Toasted Coconut Roll. Coconut icing, brown butter glaze, toasted coconut, and pecans.',
    nuts: true,
    photo: ''
  },
  og: {
    desc: 'Brown butter glaze on a soft, spiraled roll. The one that started it all.',
    photo: ''
  },
  po: { desc: 'Limited torched drop.' },
  groups: {
    og: { soldOut: false, cap: null },
    cf: { soldOut: false, cap: null },
    po: { soldOut: false, cap: null, enabled: false }
  },
  carlosPhoto: '',   // photo of Carlos, used on About Us
  handsPhoto: '',    // wide photo of hands rolling/glazing, used on About Us
  hero: '',          // big photo for the Home page (replaces the logo art)
  gallery: []        // e.g. [{src:'tray.jpg', alt:'A box of a dozen rolls'}] shows a photo strip on Home
};
