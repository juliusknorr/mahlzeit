/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Item } from './types.ts'

import { findWord, toWordList } from './words.ts'

/** Keys are the ids of the starter categories in lib/Service/SyncService.php */
const WORDS: Record<string, string> = {
	produce: 'knoblauchzehe,wurzel,erbse,zitronensaft,limettensaft,frühlingszwiebel,chilischote,chili,chilli,garlic clove,squash,shallot,pea,lemon juice,lime juice,thyme,rosemary,chives,coriander,dill,apfel,äpfel,birne,banane,orange,mandarine,zitrone,limette,traube,beere,kirsche,pfirsich,nektarine,pflaume,zwetschge,melone,ananas,mango,kiwi,avocado,tomate,gurke,paprika,zucchini,aubergine,kürbis,kartoffel,möhre,karotte,zwiebel,schalotte,knoblauch,ingwer,lauch,porree,sellerie,brokkoli,blumenkohl,kohl,kohlrabi,spinat,mangold,salat,rucola,pilz,champignon,radieschen,rettich,rote bete,spargel,fenchel,bohne,zuckerschote,petersilie,basilikum,schnittlauch,dill,koriander,minze,rosmarin,thymian,obst,gemüse,'
		+ 'apple,pear,banana,lemon,lime,grape,berry,berries,cherry,cherries,peach,plum,pineapple,tomato,cucumber,pepper,courgette,eggplant,pumpkin,potato,carrot,onion,garlic,ginger,leek,celery,broccoli,cauliflower,cabbage,spinach,salad,lettuce,mushroom,radish,asparagus,bean,parsley,basil,cilantro,mint,fruit,vegetable',
	bread: 'brot,brötchen,semmel,toast,baguette,brezel,croissant,kuchen,hefezopf,tortilla,wrap,fladenbrot,bread,roll,bun,bagel,pretzel,cake',
	meat: 'fleisch,hack,hackfleisch,gehacktes,hähnchen,huhn,pute,brust,keule,filet,rind,schwein,schnitzel,steak,gulasch,wurst,würstchen,schinken,salami,speck,aufschnitt,fisch,lachs,forelle,garnele,leberkäse,frikadelle,meat,minced meat,mince,chicken,turkey,beef,pork,sausage,ham,bacon,fish,salmon,shrimp,prawn',
	dairy: 'butterschmalz,butterflöckchen,créme fraîche,eigelb,eiweiß,egg yolk,egg white,milch,hafermilch,butter,margarine,käse,mozzarella,parmesan,feta,gouda,quark,joghurt,skyr,sahne,schmand,crème fraîche,creme fraiche,frischkäse,ei,eier,tofu,hefe,pudding,milk,cheese,yoghurt,yogurt,cream,egg,eggs,yeast',
	pantry: 'babybrei,pre milch,pre-milch,anfangsmilch,nuss-nougat-creme,schoko-creme,schokocreme,gläschen,hipp,quetschie,quetschies,milchpulver,hipp milch,folgemilch,baby food,baby formula,fruit pouch,pulver,muskat,oregano,kümmel,balsamico,brühwürfel,speisestärke,semmelbrösel,sesam,lorbeerblatt,lorbeerblätter,paprika edelsüß,paprika rosenscharf,geräucherte paprika,powder,black pepper,ground pepper,white pepper,cayenne pepper,salt and pepper,smoked paprika,sweet paprika,nutmeg,cumin,bouillon,bouillon cube,cornflour,cornstarch,baking soda,bicarbonate of soda,vanilla,vanilla extract,breadcrumbs,sesame seed,bay leaf,bay leaves,nudel,nudeln,spaghetti,pasta,penne,lasagneplatte,reis,couscous,bulgur,quinoa,linse,kichererbse,kidneybohne,mehl,zucker,salz,pfeffer,paprikapulver,gewürz,curry,zimt,backpulver,vanillezucker,natron,öl,olivenöl,rapsöl,sonnenblumenöl,essig,senf,ketchup,mayonnaise,sojasauce,soße,sauce,brühe,tomatenmark,passata,passierte tomaten,gehackte tomaten,kokosmilch,mais,thunfisch,olive,gewürzgurke,müsli,haferflocken,cornflakes,honig,marmelade,nutella,erdnussbutter,schokolade,keks,chips,gummibärchen,nüsse,nuss,mandel,rosine,zwieback,knäckebrot,apfelmus,tahini,konserve,dosentomaten,'
		+ 'noodle,rice,lentil,chickpea,flour,sugar,salt,spice,cinnamon,baking powder,oil,olive oil,vinegar,mustard,soy sauce,stock,tomato paste,chopped tomatoes,coconut milk,sweetcorn,tuna,cereal,oats,honey,jam,peanut butter,chocolate,cookie,biscuit,crisps,nuts,almond,raisin,apple sauce,lasagne sheets',
	frozen: 'eis,tiefkühl,tk,fischstäbchen,pizza,pommes,ice cream,frozen,fish fingers,fries',
	drinks: 'wasser,sprudel,mineralwasser,saft,apfelsaft,orangensaft,schorle,limo,limonade,cola,fanta,sprite,bier,wein,sekt,kaffee,kaffeebohne,espresso,tee,kakao,sirup,water,juice,lemonade,beer,wine,coffee,coffee bean,tea,cocoa',
	household: 'spülmaschinensalz,regeneriersalz,diaper cream,baby cream,klarspüler,zewa,feuchte tücher,wickelunterlage,schnuller,wundcreme,babyöl,babyshampoo,lätzchen,stilleinlage,dishwasher salt,rinse aid,changing mat,pacifier,nappy cream,baby oil,baby wipes,nursing pads,waschpulver,washing powder,klopapier,toilettenpapier,küchenrolle,taschentuch,taschentücher,müllbeutel,müllsäcke,spülmittel,spülmaschinentabs,tabs,waschmittel,weichspüler,putzmittel,reiniger,schwamm,schwämme,alufolie,frischhaltefolie,backpapier,seife,shampoo,duschgel,zahnpasta,zahnbürste,deo,creme,sonnencreme,rasierer,windel,feuchttücher,pflaster,toilet paper,kitchen roll,tissues,bin bags,washing-up liquid,dishwasher tablets,detergent,cleaner,sponge,foil,baking paper,soap,shower gel,toothpaste,toothbrush,sunscreen,razor,nappies,diapers,plasters',
	pets: 'katzenfutter,hundefutter,katzenstreu,vogelfutter,fischfutter,kaninchenfutter,hasenfutter,heu,leckerli,cat food,dog food,cat litter,bird food,birdseed,fish food,hay,dog treats',
	home: 'batterie,akku,kerze,teelicht,teelichter,glühbirne,leuchtmittel,kabel,ladekabel,schraube,schraubenzieher,dübel,nagel,nägel,hammer,werkzeug,farbe,pinsel,blume,blumenstrauß,blumenerde,pflanze,dünger,geschenkpapier,briefumschlag,briefmarke,stift,heft,schere,klebeband,feuerzeug,streichholz,streichhölzer,grillkohle,socke,zeitung,battery,batteries,candle,tea light,light bulb,charger,cable,screw,screwdriver,nail,tools,paint,paintbrush,flower,flowers,potting soil,plant,wrapping paper,envelope,stamp,pen,pencil,notebook,scissors,tape,lighter,matches,charcoal,socks,newspaper',
}
const LIST = toWordList(WORDS)
const IN_TINS = /\b(?:dosen?|glas|gläser|tins?|cans?|jars?)\b/iu

function fromWords(name: string): string | undefined {
	return /^(?:(?:tk|frozen)(?![\p{L}])|tiefkühl)/iu.test(name) ? 'frozen' : findWord(name, LIST)
}

/**
 * What was chosen for this name last time, else a guess, else empty for "Other"
 *
 * @param item name and amount of the new item
 * @param item.name item name
 * @param item.amount amount, "2 tins" is a hint
 * @param items all known items, also removed ones
 * @param categories categories in use
 */
export function findCategory({ name, amount }: { name: string, amount: string }, items: Item[], categories: Category[]): string {
	const inUse = new Set(categories.map(({ id }) => id))
	const key = name.toLowerCase()
	const last = items
		.filter((item) => inUse.has(item.categoryId) && item.name.toLowerCase() === key)
		.sort((a, b) => b.createdAt - a.createdAt)[0]
	if (last) {
		return last.categoryId
	}
	let id = fromWords(name)
	// "Tomatoes (1 large tin)"
	if (id === 'produce' || id === 'meat' ? IN_TINS.test(`${amount} ${name}`) : id === undefined && IN_TINS.test(amount)) {
		id = 'pantry'
	}
	// Lists from before these two existed
	if ((id === 'pets' || id === 'home') && !inUse.has(id)) {
		id = 'household'
	}
	return id !== undefined && inUse.has(id) ? id : ''
}
