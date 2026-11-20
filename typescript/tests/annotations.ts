import cytoscape, {
  annotationsFromCx,
  annotationsToCx,
} from '../../dist/cytoscape';
import type {
  AnnotationAttachment,
  AnnotationCollection,
  AnnotationDefinition,
  AnnotationQuery,
  AnnotationResize,
  AnnotationStyle,
} from '../../dist/cytoscape';
const link: AnnotationAttachment = {
  targetId: 'n',
  targetPoint: 'center-right',
  ownPoint: 'center-left',
  offset: { x: 4, y: 0 },
};
const definition: AnnotationDefinition = {
  kind: 'shape',
  data: { id: 'a', kind: 'application-kind' },
  text: 'Caption',
  attachment: link,
  width: 100,
  height: 40,
};
const cy = cytoscape({
  annotations: [definition],
  annotationSnapDistance: { desktop: 4, touch: 8 },
  annotationStyle: {
    defaults: { fontSize: 16 },
    shape: {
      borderWidth: { case: [{ when: { selected: true }, then: 3 }], else: 1 },
    },
  },
});
const a: AnnotationCollection = cy.annotations().first();
const query: AnnotationQuery = {
  kind: 'shape',
  selected: false,
  data: { kind: 'application-kind' },
};
cy.annotations(query)
  .data({ id: 'a', nested: { value: 3 } })
  .select()
  .detach();
const resize: AnnotationResize = { x1: 0, y1: 0, w: 80, h: 30 };
const style: AnnotationStyle = { backgroundColor: '#ffcc00' };
a.resize(resize).style(style).attachment(link).text('Caption');
cy.annotationAt({ x: 0, y: 0 });
cy.fit(undefined, 10, { includeAnnotations: false });
cy.boundingBox({ includeAnnotations: false });
annotationsFromCx(annotationsToCx(a.jsons()));
cytoscape.annotationsFromCx(cytoscape.annotationsToCx(a.jsons()));
const invalid: AnnotationAttachment = {
  targetId: 'n',
  // @ts-expect-error Edge points have exactly the declared vocabulary.
  targetPoint: 'one-third',
  ownPoint: 'center',
};
void invalid;
