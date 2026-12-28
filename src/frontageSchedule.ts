// Edges index the original Town exterior ring (before winding normalization).
// OSM node IDs read left to right from the sidewalk. Placement, materials and
// lease widths are illustrative. Empty arrays deliberately leave bays unsigned.
export type Front = {
  finish: 'green' | 'wine' | 'slate' | 'navy';
  shop?: import('./cornerShops').Shop;
  nodes: number[];
  titles?:string[];
  inset: number;
  signEndInset?: number;
  treatment?: 'brick' | 'pierce' | 'tower' | 'theatre';
};
export const schedule = new Map<string, Map<number, Front>>();
export const scheduledNodes = new Set<string>();
function wall(id: string, edge: number, finish: Front['finish'], nodes: number[] = [], treatment?: Front['treatment'], inset = 0, signEndInset = 0) {
  const key = 'bldg-' + id;
  const faces = schedule.get(key) ?? new Map<number, Front>();
  faces.set(edge, { finish, nodes, treatment, inset, signEndInset });
  schedule.set(key, faces);
  nodes.forEach(n => scheduledNodes.add('osm-node-' + n));
}

// Village, east side from Washington north to the Shields block.
wall('6eecf53e',5,'wine',[],'brick');
wall('1df1b4ef',1,'green',[11627058483],'brick'); // Caffè Nero
wall('04ce9d79',1,'wine',[],'brick');
wall('19f48b6e',1,'green',[],'brick');
wall('f53a8bb7',1,'wine',[12219263362],'brick');
wall('1eca158d',1,'green',[2458349920],'brick'); // Starbucks
wall('8546870d',6,'wine',[12219283222]);
wall('7816f28c',1,'green');
wall('eb3093f4',1,'wine');
wall('d2ab59cd',1,'green');
wall('baa3d492',1,'wine',[12662167196]); // Warhammer
wall('b1aa4ef1',1,'green');
wall('3bec0944',4,'green',[],'brick');
wall('02e09615',1,'wine',[],'brick');
wall('e484dd80',1,'green',[],'brick');
wall('d460d282',1,'wine',[],'brick');
wall('f3743021',2,'green',[],'brick');
wall('f884dc05',1,'wine',[11627058484],'brick'); // Martin's
wall('e655d8a5',3,'green',[],'brick');
// Village, west side. Dunkin' and Merai share one Town wall.
wall('ca498eae',1,'green',[],'brick');
wall('0d15f3fc',3,'green',[13970311503],'brick');
wall('25956c5a',3,'wine',[],'brick');
wall('ea684b88',7,'green',[2458349917,13970311501],'brick');
wall('af72c1a8',2,'wine',[13970311502]);
wall('54c5abc1',1,'green');
wall('88e22ca4',4,'wine',[2458349919]);
wall('c8967744',3,'green',[13061975301]);
wall('55547a14',3,'wine');

// Pierce is divided into separate GIS polygons even at the corner.
for (const [id, edge] of [['5d7fcd62',0],['5d7fcd62',6],['0fe66c7f',0],['369ba636',0],
  ['369ba636',10],['369ba636',6],['369ba636',7],['369ba636',8],['c65ce7de',8],
  ] as const) wall(id,edge,'green',[],'pierce');
wall('369ba636',4,'green',[],'tower');
wall('c65ce7de',7,'green',[11450672685],'pierce');
wall('d5dbb452',3,'green',[2458211527],'pierce');
wall('02f1b5a8',0,'slate',[14182805001]);
// 282's long survey edge doubles back over 280. Render only its exposed length.
wall('b681483c',0,'wine',[11450751483],undefined,3.94);
wall('b86b3c4e',3,'navy');
wall('f9aff4ba',3,'green');
wall('e151f1a9',3,'slate');
wall('ac27b5b2',3,'wine',[2340900975],undefined,0,.55); // shared end under the marquee
wall('d075d258',3,'navy',[2340900976],'theatre');
wall('474c9809',4,'green');
wall('a382b7b7',4,'slate');
wall('2e08b8cd',3,'wine');
wall('5de5b36d',3,'navy',[2340900236]);
wall('ed02457d',3,'slate');
wall('a08fb310',3,'green');
wall('9f722527',4,'wine');
wall('ea7a640d',3,'navy');
wall('164b84c0',3,'green');
wall('4b7a1a04',3,'slate');
wall('0e319405',4,'wine',[2340900240]);
// Opposite the theatre
wall('bf9063c9',1,'green');
wall('689c086e',1,'slate');
wall('10946677',12,'navy',[2389024798]);
wall('8d6295a3',1,'wine');
wall('233e26d4',1,'green');
wall('54511b68',1,'slate',[2340887940]);
wall('f7515cbe',6,'wine',[2340887946]);
wall('7fc1340e',1,'navy');
wall('d77deac2',1,'green');
wall('5f0f14a9',3,'slate',[2340887972]);
wall('db2c0599',1,'wine');
wall('626fec96',13,'green',[2340900235]);

// The published bank address is 1324 Beacon. Wall assignments are estimated.
// Suppress the superseded OSM label on the other polygon of this branch.
scheduledNodes.add('osm-node-2320137668');
function shop(id:string,edge:number,key:NonNullable<Front['shop']>,node?:number){
  if(!schedule.get('bldg-'+id)?.has(edge)) wall(id,edge,'slate',node?[node]:[]);
  schedule.get('bldg-'+id)!.get(edge)!.shop=key;
}
for(const edge of [0,4,6,7,8,10])
  shop('369ba636',edge,edge===10?'entrance':edge===4||edge===0?'bank':'bankSide');
for(const [id,edge] of [['5d7fcd62',0],['5d7fcd62',6],['0fe66c7f',0],['c65ce7de',8]] as const)
  shop(id,edge,'return');
shop('968a0e4b',8,'return');
shop('5d7fcd62',0,'burdick');
shop('16cf0ef5',0,'realty');
shop('c65ce7de',7,'taco');
shop('d5dbb452',3,'paris');
shop('c7580163',0,'verizon');
shop('3315a898',1,'wax');
shop('3a0750ae',1,'mini',2458211526);
shop('bf9063c9',1,'top');
shop('10946677',12,'book');
